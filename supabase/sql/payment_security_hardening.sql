-- ==============================================================================
-- Migration: Payment & wallet security hardening (2026-12-14)
-- ------------------------------------------------------------------------------
-- Closes holes found in the Dec 2026 review in functions/policies that are
-- already LIVE. Safe to re-run (idempotent). Apply to TEST → DEV → PROD.
--
-- Because the repo's SQL files are not a reliable copy of what is live, the
-- function fixes below PATCH THE LIVE DEFINITION in place (a guard block is
-- injected right after the first BEGIN) instead of overwriting the function
-- with a possibly-stale copy from this repo. Each patch prints a NOTICE.
--
--   1. admin_activate_green_card      — had no admin check; any signed-in user
--                                       could activate a Green Card (and pay
--                                       sponsor + core-driver bonuses) for free.
--   2. pay_checkout_with_wallet       — trusted p_user_id/p_amount from the
--                                       browser; a NEGATIVE amount ADDED money.
--   3. pay_checkout_with_split        — callable by anon, never verified the
--                                       card reference, negative amounts. Not
--                                       used by either app → service_role only.
--   4. distribute_core_driver_bonuses — callable by any signed-in user; each
--                                       call with a new card number paid ₦50
--                                       to every core driver → internal only.
--   5. profiles                       — users can UPDATE their own row; only
--                                       `role` was protected. Balance, Green
--                                       Card, matrix and permission columns
--                                       are now protected the same way.
-- ==============================================================================

-- ── Helper: inject a guard block after the first BEGIN of every overload ──────
CREATE OR REPLACE FUNCTION pg_temp.inject_guard(p_name text, p_marker text, p_guard text)
RETURNS void
LANGUAGE plpgsql
AS $helper$
DECLARE
  r   record;
  def text;
  patched text;
BEGIN
  FOR r IN
    SELECT p.oid, l.lanname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language  l ON l.oid = p.prolang
    WHERE n.nspname = 'public' AND p.proname = p_name
  LOOP
    def := pg_get_functiondef(r.oid);
    IF r.lanname <> 'plpgsql' THEN
      RAISE NOTICE '% (%): not plpgsql, skipped — patch by hand', p_name, r.oid::regprocedure;
      CONTINUE;
    END IF;
    IF position(p_marker IN def) > 0 THEN
      RAISE NOTICE '% (%): already patched', p_name, r.oid::regprocedure;
      CONTINUE;
    END IF;
    -- first line consisting only of BEGIN (the body's outer block)
    patched := regexp_replace(def, '(\n[ \t]*BEGIN[ \t]*\r?\n)', E'\\1' || p_guard || E'\n  -- AGROHEAL_GUARD_END\n');
    IF patched = def THEN
      RAISE NOTICE '% (%): BEGIN not found, skipped — patch by hand', p_name, r.oid::regprocedure;
      CONTINUE;
    END IF;
    BEGIN
      EXECUTE patched;
      RAISE NOTICE '% (%): patched', p_name, r.oid::regprocedure;
    EXCEPTION WHEN others THEN
      RAISE NOTICE '% (%): patch FAILED (%), left unchanged — patch by hand',
        p_name, r.oid::regprocedure, SQLERRM;
    END;
  END LOOP;
END;
$helper$;

-- "Trusted caller" = the backend's service key, or someone running SQL directly
-- as postgres (SQL editor / psql). Note: inside a SECURITY DEFINER function
-- current_user is always the owner, so session_user is what identifies psql.

-- ── 1. admin_activate_green_card: admins only ────────────────────────────────
SELECT pg_temp.inject_guard(
  'admin_activate_green_card',
  'AGROHEAL_GUARD_ADMIN_V1',
  $g$  -- AGROHEAL_GUARD_ADMIN_V1: admins / backend only
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR public.is_admin(auth.uid())
  ) THEN
    RAISE EXCEPTION 'Not authorized: admin only' USING ERRCODE = '42501';
  END IF;$g$
);

-- ── 2. pay_checkout_with_wallet: own wallet, positive amounts, priced slots ───
-- ₦5,000 = BASE_SLOT_PRICE in packages/shared/src/businessRules.ts.
SELECT pg_temp.inject_guard(
  'pay_checkout_with_wallet',
  'AGROHEAL_GUARD_WALLET_V1',
  $g$  -- AGROHEAL_GUARD_WALLET_V1
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR p_user_id = auth.uid()
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to pay from this wallet.');
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_slots IS NULL OR p_slots < 0 OR p_slots > 100 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid amount or slot count.');
  END IF;
  IF p_slots > 0 AND (p_slot_price IS NULL OR p_slot_price < 5000 OR p_amount < p_slots * p_slot_price) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Amount does not cover the requested slots.');
  END IF;
  -- Serialise concurrent spends from the same wallet (prevents double-spend)
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;$g$
);

-- ── 3 & 4. Internal-only functions ────────────────────────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('pay_checkout_with_split', 'distribute_core_driver_bonuses')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    RAISE NOTICE '%: now service_role only', r.sig;
  END LOOP;
END $$;

-- ── 5. Protect money / status / permission columns on profiles ───────────────
-- SECURITY INVOKER on purpose: current_user is 'authenticated' for a direct
-- PostgREST write, but the owner (postgres) inside SECURITY DEFINER RPCs and
-- for the service key, so legitimate server-side writes pass through.
-- Columns are handled by name via jsonb so columns missing on a given
-- database are simply skipped.
CREATE OR REPLACE FUNCTION public.guard_profile_protected_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_protected text[] := ARRAY[
    -- balances & earnings
    'referral_earnings', 'wallet_balance', 'affiliate_balance', 'slot_bonus',
    'total_referrals', 'green_card_fee',
    -- membership / activation state
    'member_id', 'has_greencard', 'is_green_card_holder', 'greencard_status',
    'has_purchased_starter_pack', 'is_wealth_creation_active', 'is_legacy',
    -- network placement
    'sponsor_id', 'placement_parent_id', 'matrix_depth', 'matrix_position',
    -- verification & permissions
    'kyc_status', 'custom_permissions'
  ];
  v_old jsonb;
  v_new jsonb;
  v_col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Profiles are created by the signup trigger / backend / admins, never by a
  -- user writing directly (no code path in apps/web does this).
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Profiles are created by the system' USING ERRCODE = '42501';
  END IF;

  -- UPDATE: silently keep the old value of every protected column, so normal
  -- profile edits (name, phone, state, avatar…) keep working.
  v_new := to_jsonb(NEW);
  v_old := to_jsonb(OLD);
  FOREACH v_col IN ARRAY v_protected LOOP
    IF v_old ? v_col THEN
      v_new := jsonb_set(v_new, ARRAY[v_col], v_old -> v_col);
    END IF;
  END LOOP;

  NEW := jsonb_populate_record(NEW, v_new); 
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profile_protected_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_protected_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_protected_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_protected_fields();
