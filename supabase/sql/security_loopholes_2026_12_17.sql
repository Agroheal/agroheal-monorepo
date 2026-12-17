-- ==============================================================================
-- Migration: Close the loopholes found on 2026-12-17
-- ------------------------------------------------------------------------------
-- Safe to re-run (idempotent). Run it in the Supabase SQL Editor as one script.
-- Every change prints a NOTICE so you can see what it did.
--
--  A. Email backdoor: is_admin() treated whoever signed in as
--     developerelijah360@gmail.com as an admin. Signup does not verify email
--     ownership, so once that address was free anyone could claim it.
--     Admin rights now come ONLY from profiles.role.
--  B. Support → super admin escalation: the role guard let anyone that
--     is_admin() accepts change ANY role. On prod that may include 'support'.
--     Now only admin/super_admin can change roles, and only a super_admin can
--     grant, remove or change admin / super_admin.
--  C. Profiles: members could edit their own email, permission flags,
--     instalment status and so on. Core-driver bonuses are paid by matching
--     profiles.email, so a member who copied a core driver's email would get
--     paid. These columns are now protected too.
--  D. Free slots / fake payments: the browser could insert ACTIVE
--     slot_subscriptions rows and mark other_payments / transactions as paid.
--     Members (authenticated / anon) can no longer write money tables, except
--     the narrow pending-checkout steps the web app really uses.
--  E. Duplicate settlement (Oct 2026: 13 members, 25 free slots): one
--     Flutterwave payment was settled against several checkouts. The database
--     now refuses a second "paid" transaction for the same gateway payment,
--     a second slot for the same transaction, and the same instalment
--     reference twice. This applies to EVERYONE, including the server.
--
-- Not changed (business data, see report): the core-driver email list inside
-- distribute_core_driver_bonuses, and existing duplicate rows (management decides).
-- ==============================================================================


-- ── 0. Strict admin check used by the new guards ──────────────────────────────
-- Deliberately does NOT include 'support' (support is read-only in the admin UI).
CREATE OR REPLACE FUNCTION public.is_platform_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role IN ('admin', 'super_admin')
  );
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_super_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role = 'super_admin'
  );
$$;
REVOKE ALL ON FUNCTION public.is_super_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated, service_role;


-- ── A. is_admin(): drop the email backdoor, keep the live role list ───────────
DO $$
DECLARE
  v_def     text;
  v_support boolean;
  v_roles   text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'is_admin'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user_id uuid';

  -- Keep today's behaviour for the support role (RLS read policies rely on it);
  -- only the email shortcut is removed.
  v_support := COALESCE(v_def ILIKE '%''support''%', false);
  v_roles := CASE WHEN v_support THEN $r$('admin', 'super_admin', 'support')$r$
                  ELSE $r$('admin', 'super_admin')$r$ END;

  EXECUTE format($f$
    CREATE OR REPLACE FUNCTION public.is_admin(p_user_id uuid DEFAULT auth.uid())
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public
    AS $body$
      SELECT p_user_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_user_id AND role IN %s
      );
    $body$;
  $f$, v_roles);

  RAISE NOTICE 'A. is_admin(): email backdoor removed. Roles accepted: %', v_roles;
END $$;

GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, anon, service_role;

-- Report any OTHER function that still hard-codes a personal email address.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosrc ~* '[a-z0-9._%+-]+@(gmail|yahoo|outlook|hotmail)\.'
  LOOP
    RAISE NOTICE 'A. CHECK BY HAND: public.%(%) still contains an email address', r.proname, r.args;
  END LOOP;
END $$;


-- ── B. Role changes: platform admins only; admin/super_admin by super_admin ──
CREATE OR REPLACE FUNCTION public.prevent_role_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_role text := CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD.role, 'user') ELSE 'user' END;
BEGIN
  IF NEW.role IS NOT DISTINCT FROM v_old_role THEN
    RETURN NEW;
  END IF;

  -- Only browser sessions are checked. The server (service_role), the SQL editor
  -- and internal triggers have no 'authenticated'/'anon' JWT role.
  -- (current_user cannot be used here: this function is SECURITY DEFINER.)
  IF COALESCE(auth.role(), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to change role' USING ERRCODE = '42501';
  END IF;

  IF (NEW.role IN ('admin', 'super_admin') OR v_old_role IN ('admin', 'super_admin'))
     AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a super admin can grant or remove admin / super admin' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_self_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_self_escalation
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_self_escalation();

DO $$ BEGIN RAISE NOTICE 'B. Role guard: only admin/super_admin change roles; only super_admin touches admin roles'; END $$;


-- ── C. Profiles: protect more columns from self-edit ─────────────────────────
CREATE OR REPLACE FUNCTION public.guard_profile_protected_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
  v_protected text[] := ARRAY[
    -- balances & earnings
    'referral_earnings', 'wallet_balance', 'affiliate_balance', 'slot_bonus',
    'total_referrals', 'green_card_fee', 'green_card_points',
    'advance_debt_balance', 'advance_debt_total',
    -- membership / activation state
    'member_id', 'has_greencard', 'is_green_card_holder', 'greencard_status',
    'has_purchased_starter_pack', 'is_wealth_creation_active', 'is_legacy',
    'green_card_activated_at', 'first_five_completed',
    'has_active_instalment_plan', 'instalment_plan_status',
    -- network placement
    'sponsor_id', 'placement_parent_id', 'matrix_depth', 'matrix_position',
    'placement_status', 'holding_tank_expires_at', 'is_default_sponsor',
    -- identity, verification & permissions
    'email', 'is_email_verified', 'email_verified_at',
    'kyc_status', 'bank_verified', 'is_suspended',
    'custom_permissions', 'can_manage_system_configs'
  ];
  v_old jsonb;
  v_new jsonb;
  v_col text;
BEGIN
  -- Server, SQL editor and SECURITY DEFINER functions (e.g. the auth email sync)
  -- are not 'authenticated'/'anon', so they pass. So do real platform admins.
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_platform_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Profiles are created by the system' USING ERRCODE = '42501';
  END IF;

  -- UPDATE: silently keep the old value of every protected column, so normal
  -- profile edits (name, phone, state, avatar, bank details…) keep working.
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

DO $$ BEGIN RAISE NOTICE 'C. Profiles: email, permission, verification and instalment columns are now protected'; END $$;


-- ── D1. Money tables members must never write directly ───────────────────────
CREATE OR REPLACE FUNCTION public.guard_member_writes_blocked()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed: % is written by the server only', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.guard_member_writes_blocked() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'slot_subscriptions', 'wallet_ledger', 'withdrawals', 'subscriptions',
    'green_card_points_ledger', 'treasury_pools_ledger', 'company_revenue_sweeps',
    'greencard_instalment_plans', 'greencard_instalment_payments'
  ] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'D1. skipped % (table not found)', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_guard_member_writes ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_guard_member_writes BEFORE INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.guard_member_writes_blocked()', t);
    RAISE NOTICE 'D1. members can no longer write public.%', t;
  END LOOP;
END $$;


-- ── D2. transactions: members may only create/point a PENDING checkout ───────
CREATE OR REPLACE FUNCTION public.guard_transactions_member_writes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_platform_admin(auth.uid()) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Not allowed: transactions are never deleted by members' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Not allowed: checkout for another member' USING ERRCODE = '42501';
    END IF;
    -- A member-created checkout always starts unpaid and unverified.
    NEW.status := 'pending';
    NEW.notes := NULL;
    NEW.verified_by := NULL;
    NEW.payment_reference := NULL;
  ELSE
    -- UPDATE: only transaction_ref (once, while empty) and payment_method may change.
    v_new := to_jsonb(NEW);
    v_old := to_jsonb(OLD);
    IF OLD.transaction_ref IS NULL THEN
      v_old := jsonb_set(v_old, '{transaction_ref}', COALESCE(v_new -> 'transaction_ref', 'null'::jsonb));
    END IF;
    v_old := jsonb_set(v_old, '{payment_method}', COALESCE(v_new -> 'payment_method', 'null'::jsonb));
    IF v_old ? 'updated_at' THEN
      v_old := jsonb_set(v_old, '{updated_at}', COALESCE(v_new -> 'updated_at', 'null'::jsonb));
    END IF;
    NEW := jsonb_populate_record(NEW, v_old);
  END IF;

  -- A member may not point their checkout at a reference that already exists
  -- (that would let the reconciler settle it with someone else's payment).
  IF NEW.transaction_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.transaction_ref = NEW.transaction_ref
      AND (TG_OP = 'INSERT' OR t.id <> NEW.id)
  ) THEN
    RAISE EXCEPTION 'Not allowed: this payment reference is already in use' USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_transactions_member_writes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_transactions_member_writes ON public.transactions;
CREATE TRIGGER trg_guard_transactions_member_writes
  BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transactions_member_writes();

DO $$ BEGIN RAISE NOTICE 'D2. transactions: members can only create pending checkouts'; END $$;


-- ── D3. other_payments: members may only record PENDING payments ─────────────
CREATE OR REPLACE FUNCTION public.guard_other_payments_member_writes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old jsonb;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_platform_admin(auth.uid()) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Not allowed: payment for another member' USING ERRCODE = '42501';
    END IF;
    NEW.status := 'pending';
    RETURN NEW;
  END IF;

  -- UPDATE: only the gateway reference may be saved, and only while pending.
  IF OLD.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Not allowed: payment already processed' USING ERRCODE = '42501';
  END IF;
  v_old := jsonb_set(to_jsonb(OLD), '{transaction_ref}', COALESCE(to_jsonb(NEW) -> 'transaction_ref', 'null'::jsonb));
  NEW := jsonb_populate_record(NEW, v_old);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_other_payments_member_writes() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.other_payments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_guard_other_payments_member_writes ON public.other_payments;
    CREATE TRIGGER trg_guard_other_payments_member_writes
      BEFORE INSERT OR UPDATE OR DELETE ON public.other_payments
      FOR EACH ROW EXECUTE FUNCTION public.guard_other_payments_member_writes();
    RAISE NOTICE 'D3. other_payments: members can only record pending payments';
  END IF;
END $$;


-- ── E1. One gateway payment can settle only ONE transaction (everyone) ───────
CREATE OR REPLACE FUNCTION public.transaction_gateway_ref(p_notes text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT substring(p_notes from 'Gateway Ref: ([A-Za-z0-9_\-]+)');
$$;

CREATE OR REPLACE FUNCTION public.guard_duplicate_settlement()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_paid text[] := ARRAY['paid', 'success', 'successful', 'completed', 'confirmed'];
  v_note_ref text;
  v_clash bigint;
BEGIN
  IF NOT (lower(COALESCE(NEW.status, '')) = ANY (v_paid)) THEN
    RETURN NEW;
  END IF;

  -- Only check when the row becomes paid or its gateway details change.
  IF TG_OP = 'UPDATE'
     AND lower(COALESCE(OLD.status, '')) = ANY (v_paid)
     AND OLD.notes IS NOT DISTINCT FROM NEW.notes
     AND OLD.transaction_ref IS NOT DISTINCT FROM NEW.transaction_ref THEN
    RETURN NEW;
  END IF;

  v_note_ref := public.transaction_gateway_ref(NEW.notes);

  SELECT t.id INTO v_clash
  FROM public.transactions t
  WHERE t.id <> NEW.id
    AND lower(COALESCE(t.status, '')) = ANY (v_paid)
    AND (
         (v_note_ref IS NOT NULL AND (t.transaction_ref = v_note_ref
                                      OR public.transaction_gateway_ref(t.notes) = v_note_ref))
      OR (NEW.transaction_ref IS NOT NULL AND (t.transaction_ref = NEW.transaction_ref
                                               OR public.transaction_gateway_ref(t.notes) = NEW.transaction_ref))
    )
  LIMIT 1;

  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION 'DUPLICATE_SETTLEMENT_BLOCKED: gateway payment % already settled transaction #%',
      COALESCE(v_note_ref, NEW.transaction_ref), v_clash
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_duplicate_settlement() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_duplicate_settlement ON public.transactions;
CREATE TRIGGER trg_guard_duplicate_settlement
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_duplicate_settlement();

DO $$ BEGIN RAISE NOTICE 'E1. transactions: a gateway payment can now settle only one transaction'; END $$;


-- ── E2. One slot row per transaction, one record per instalment reference ────
DO $$
DECLARE
  v_dups int;
BEGIN
  SELECT count(*) INTO v_dups FROM (
    SELECT transaction_id FROM public.slot_subscriptions
    WHERE transaction_id IS NOT NULL GROUP BY transaction_id HAVING count(*) > 1
  ) d;
  IF v_dups = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_slot_subscriptions_transaction_id
      ON public.slot_subscriptions (transaction_id) WHERE transaction_id IS NOT NULL;
    RAISE NOTICE 'E2. slot_subscriptions: one slot row per transaction (unique index)';
  ELSE
    RAISE NOTICE 'E2. NOT ADDED: % transactions already have more than one slot row — clean up first, then re-run', v_dups;
  END IF;

  IF to_regclass('public.greencard_instalment_payments') IS NOT NULL THEN
    SELECT count(*) INTO v_dups FROM (
      SELECT reference FROM public.greencard_instalment_payments
      WHERE reference IS NOT NULL GROUP BY reference HAVING count(*) > 1
    ) d;
    IF v_dups = 0 THEN
      CREATE UNIQUE INDEX IF NOT EXISTS uq_greencard_instalment_payments_reference
        ON public.greencard_instalment_payments (reference) WHERE reference IS NOT NULL;
      RAISE NOTICE 'E2. greencard_instalment_payments: each payment reference recorded once (unique index)';
    ELSE
      RAISE NOTICE 'E2. NOT ADDED: % instalment references are already recorded twice — clean up first, then re-run', v_dups;
    END IF;
  END IF;
END $$;


-- ── Verification (read the result grid) ──────────────────────────────────────
SELECT 'is_admin has no email backdoor' AS check_name,
       NOT (pg_get_functiondef('public.is_admin(uuid)'::regprocedure) ILIKE '%@%') AS ok
UNION ALL
SELECT 'role guard trigger', EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_prevent_role_self_escalation')
UNION ALL
SELECT 'profile guard protects email', pg_get_functiondef('public.guard_profile_protected_fields()'::regprocedure) ILIKE '%''email''%'
UNION ALL
SELECT 'slot_subscriptions member-write guard', EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_guard_member_writes' AND tgrelid = 'public.slot_subscriptions'::regclass)
UNION ALL
SELECT 'transactions member guard', EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_guard_transactions_member_writes')
UNION ALL
SELECT 'duplicate settlement guard', EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_guard_duplicate_settlement')
UNION ALL
SELECT 'at least one super_admin exists', EXISTS (SELECT 1 FROM public.profiles WHERE role = 'super_admin');
