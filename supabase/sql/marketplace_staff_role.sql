-- ============================================================================
-- Marketplace Staff role (17 Dec 2026)
--
-- Lets an admin make someone "Marketplace Staff" (profiles.role =
-- 'marketplace_staff'). Staff can:
--   * see all stalls, products, orders, NDC centres and order history
--   * verify / reject stalls            (marketplace_set_stall_verification)
--   * approve / reject product prices   (marketplace_review_price)
--   * activate / archive products       (direct update; price fields stay locked)
--   * record an NDC check on an order   (marketplace_ndc_inspect)
--   * see the name / phone / email of stall owners, buyers and NDC operators
-- Staff can NOT:
--   * change the margin split           (marketplace_set_margin_config stays admin-only)
--   * cancel orders / move deposits     (marketplace_admin_cancel stays admin-only)
--   * create, edit or delete NDC centres
--   * see wallets, treasury, withdrawals, payments or other members
--   * give anyone a role
--
-- Who can give the role: any admin or the super admin. This already follows
-- from the role guard added in security_loopholes_2026_12_17.sql (only
-- admin/super_admin may change roles; only super_admin touches admin roles).
--
-- Safe to run more than once. Runs as one transaction: if any step fails,
-- nothing is changed.
-- ============================================================================

BEGIN;

-- ── 0. Allow the new value in profiles.role ──────────────────────────────────
-- Handles both an enum column and a CHECK (role IN (...)) constraint.
DO $$
DECLARE
  v_type text;
  r      record;
  v_new  text;
BEGIN
  SELECT a.atttypid::regtype::text INTO v_type
  FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
  WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'role' AND t.typtype = 'e';
  IF v_type IS NOT NULL THEN
    EXECUTE format('ALTER TYPE %s ADD VALUE IF NOT EXISTS %L', v_type, 'marketplace_staff');
    RAISE NOTICE '0. Role enum % now allows marketplace_staff', v_type;
  END IF;

  FOR r IN
    SELECT c.conname, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrole\M'
  LOOP
    IF r.def ILIKE '%marketplace_staff%' THEN
      CONTINUE;
    END IF;
    IF position('''support''::text' IN r.def) = 0 THEN
      RAISE EXCEPTION 'STOPPED: constraint % limits roles in a way this script does not know. Send this to Claude: %',
        r.conname, r.def;
    END IF;
    v_new := replace(r.def, '''support''::text', '''support''::text, ''marketplace_staff''::text');
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.profiles ADD CONSTRAINT %I %s', r.conname, v_new);
    RAISE NOTICE '0. Constraint % now allows marketplace_staff', r.conname;
  END LOOP;
END $$;


-- ── 1. Helper functions ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_marketplace_staff(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role::text = 'marketplace_staff'
  );
$$;
REVOKE ALL ON FUNCTION public.is_marketplace_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_marketplace_staff(uuid) TO authenticated, service_role;

-- Everyone who could run the marketplace before (is_admin) plus Marketplace Staff.
CREATE OR REPLACE FUNCTION public.is_marketplace_manager(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin(p_user_id) OR public.is_marketplace_staff(p_user_id);
$$;
REVOKE ALL ON FUNCTION public.is_marketplace_manager(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_marketplace_manager(uuid) TO authenticated, service_role;


-- ── 2. Let staff use the three approval actions ──────────────────────────────
-- Patches the LIVE definitions (the repo copies can differ from production):
-- only the "is this an admin?" check changes; everything else stays as it is.
DO $$
DECLARE
  v_fn   text;
  v_n    int;
  v_def  text;
  v_new  text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'marketplace_set_stall_verification',
    'marketplace_review_price',
    'marketplace_ndc_inspect'
  ] LOOP
    SELECT count(*) INTO v_n
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'STOPPED: expected 1 function called %, found %. Nothing changed.', v_fn, v_n;
    END IF;

    SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = v_fn;

    IF position('is_marketplace_manager(' IN v_def) > 0 THEN
      RAISE NOTICE '2. % already allows Marketplace Staff', v_fn;
      CONTINUE;
    END IF;

    v_new := replace(v_def, 'public.is_admin(', 'public.is_marketplace_manager(');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'STOPPED: % has no public.is_admin( check. Send this to Claude. Nothing changed.', v_fn;
    END IF;
    EXECUTE v_new;
    RAISE NOTICE '2. % now allows Marketplace Staff', v_fn;
  END LOOP;
END $$;


-- ── 3. Read access for staff (view only) ─────────────────────────────────────
-- Margin config is deliberately NOT in this list.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'marketplace_stalls',
    'marketplace_stall_standards',
    'marketplace_products',
    'ndc_centres',
    'marketplace_orders',
    'marketplace_order_items',
    'marketplace_escrow_ledger',
    'marketplace_deliveries',
    'marketplace_checkout_groups',
    'marketplace_order_events'
  ] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE '3. Table % does not exist here, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS "Marketplace staff can view" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Marketplace staff can view" ON public.%I FOR SELECT TO authenticated '
      'USING (public.is_marketplace_staff(auth.uid()))', t);
  END LOOP;
END $$;

-- Activate / archive products. The existing price guard still stops staff
-- from changing any price field directly; prices only change through
-- marketplace_review_price.
DROP POLICY IF EXISTS "Marketplace staff can moderate products" ON public.marketplace_products;
CREATE POLICY "Marketplace staff can moderate products" ON public.marketplace_products
  FOR UPDATE TO authenticated
  USING (public.is_marketplace_staff(auth.uid()))
  WITH CHECK (public.is_marketplace_staff(auth.uid()));

-- Contact details of the people in the marketplace only (stall owners, buyers,
-- NDC operators), so the admin pages can show names. Not other members.
DROP POLICY IF EXISTS "Marketplace staff view marketplace people" ON public.profiles;
CREATE POLICY "Marketplace staff view marketplace people" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.is_marketplace_staff(auth.uid())
    AND (
      EXISTS (SELECT 1 FROM public.marketplace_stalls s WHERE s.owner_id = profiles.id)
      OR EXISTS (SELECT 1 FROM public.marketplace_orders o WHERE o.buyer_id = profiles.id)
      OR EXISTS (SELECT 1 FROM public.ndc_centres c WHERE c.operator_id = profiles.id)
    )
  );

COMMIT;


-- ── 4. Check (every row should say ok = true) ────────────────────────────────
SELECT 'staff helper functions exist' AS check_name,
       to_regprocedure('public.is_marketplace_manager(uuid)') IS NOT NULL
   AND to_regprocedure('public.is_marketplace_staff(uuid)') IS NOT NULL AS ok
UNION ALL
SELECT 'staff can verify stalls',
       pg_get_functiondef('public.marketplace_set_stall_verification'::regproc) LIKE '%is_marketplace_manager(%'
UNION ALL
SELECT 'staff can review prices',
       pg_get_functiondef('public.marketplace_review_price'::regproc) LIKE '%is_marketplace_manager(%'
UNION ALL
SELECT 'staff can record NDC checks',
       pg_get_functiondef('public.marketplace_ndc_inspect'::regproc) LIKE '%is_marketplace_manager(%'
UNION ALL
SELECT 'margins still admin-only',
       pg_get_functiondef('public.marketplace_set_margin_config'::regproc) NOT LIKE '%is_marketplace_manager%'
UNION ALL
SELECT 'cancelling orders still admin-only',
       pg_get_functiondef('public.marketplace_admin_cancel'::regproc) NOT LIKE '%is_marketplace_manager%'
UNION ALL
SELECT 'staff can view orders',
       EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'marketplace_orders' AND policyname = 'Marketplace staff can view');
