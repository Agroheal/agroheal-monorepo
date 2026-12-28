-- ============================================================================
-- NDC Staff role (28 Dec 2026)
--
-- Lets an admin make someone "NDC Staff" (profiles.role = 'ndc_staff').
-- NDC Staff are kept FULLY SEPARATE from Marketplace Staff. They can:
--   * see every NDC centre (headquarters + sub-centres)
--   * create / edit / delete NDC centres
--   * see every NDC application
--   * approve / reject NDC applications   (ndc_review_application)
--   * see the name / email of NDC operators and applicants
-- NDC Staff can NOT:
--   * touch the marketplace (stalls, products, prices, orders, margins)
--   * record NDC checks on marketplace orders (that stays Marketplace Staff)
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
    EXECUTE format('ALTER TYPE %s ADD VALUE IF NOT EXISTS %L', v_type, 'ndc_staff');
    RAISE NOTICE '0. Role enum % now allows ndc_staff', v_type;
  END IF;

  FOR r IN
    SELECT c.conname, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrole\M'
  LOOP
    IF r.def ILIKE '%ndc_staff%' THEN
      CONTINUE;
    END IF;
    IF position('''support''::text' IN r.def) = 0 THEN
      RAISE EXCEPTION 'STOPPED: constraint % limits roles in a way this script does not know. Send this to Claude: %',
        r.conname, r.def;
    END IF;
    v_new := replace(r.def, '''support''::text', '''support''::text, ''ndc_staff''::text');
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.profiles ADD CONSTRAINT %I %s', r.conname, v_new);
    RAISE NOTICE '0. Constraint % now allows ndc_staff', r.conname;
  END LOOP;
END $$;


-- ── 1. Helper functions ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_ndc_staff(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role::text = 'ndc_staff'
  );
$$;
REVOKE ALL ON FUNCTION public.is_ndc_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ndc_staff(uuid) TO authenticated, service_role;

-- Everyone who could run the NDC network before (is_admin) plus NDC Staff.
CREATE OR REPLACE FUNCTION public.is_ndc_manager(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin(p_user_id) OR public.is_ndc_staff(p_user_id);
$$;
REVOKE ALL ON FUNCTION public.is_ndc_manager(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ndc_manager(uuid) TO authenticated, service_role;


-- ── 2. Let NDC Staff review applications ─────────────────────────────────────
-- Patches the LIVE definition (the repo copy can differ from production):
-- only the "is this an admin?" check changes; everything else stays as it is.
DO $$
DECLARE
  v_n   int;
  v_def text;
  v_new text;
BEGIN
  SELECT count(*) INTO v_n
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'ndc_review_application';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'STOPPED: expected 1 function called ndc_review_application, found %. Nothing changed.', v_n;
  END IF;

  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'ndc_review_application';

  IF position('is_ndc_staff(' IN v_def) > 0 THEN
    RAISE NOTICE '2. ndc_review_application already allows NDC Staff';
  ELSE
    v_new := replace(
      v_def,
      'NOT public.is_admin(v_actor)',
      'NOT (public.is_admin(v_actor) OR public.is_ndc_staff(v_actor))'
    );
    IF v_new = v_def THEN
      RAISE EXCEPTION 'STOPPED: ndc_review_application has no NOT public.is_admin(v_actor) check. Send this to Claude. Nothing changed.';
    END IF;
    EXECUTE v_new;
    RAISE NOTICE '2. ndc_review_application now allows NDC Staff';
  END IF;
END $$;


-- ── 3. Row Level Security: NDC Staff manage the NDC network ──────────────────
-- ndc_centres: full manage (create / edit / delete).
DROP POLICY IF EXISTS "NDC staff manage all ndc centres" ON public.ndc_centres;
CREATE POLICY "NDC staff manage all ndc centres" ON public.ndc_centres
  FOR ALL TO authenticated
  USING (public.is_ndc_staff(auth.uid()))
  WITH CHECK (public.is_ndc_staff(auth.uid()));

-- ndc_applications: full manage (view / approve / reject).
DROP POLICY IF EXISTS "NDC staff manage all ndc applications" ON public.ndc_applications;
CREATE POLICY "NDC staff manage all ndc applications" ON public.ndc_applications
  FOR ALL TO authenticated
  USING (public.is_ndc_staff(auth.uid()))
  WITH CHECK (public.is_ndc_staff(auth.uid()));

-- Contact details of the people in the NDC network only (operators,
-- applicants), so the admin pages can show names. Not other members.
DROP POLICY IF EXISTS "NDC staff view ndc people" ON public.profiles;
CREATE POLICY "NDC staff view ndc people" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.is_ndc_staff(auth.uid())
    AND (
      EXISTS (SELECT 1 FROM public.ndc_centres c WHERE c.operator_id = profiles.id)
      OR EXISTS (SELECT 1 FROM public.ndc_applications a WHERE a.applicant_id = profiles.id)
    )
  );

COMMIT;


-- ── 4. Check (every row should say ok = true) ────────────────────────────────
SELECT 'ndc helper functions exist' AS check_name,
       to_regprocedure('public.is_ndc_manager(uuid)') IS NOT NULL
   AND to_regprocedure('public.is_ndc_staff(uuid)') IS NOT NULL AS ok
UNION ALL
SELECT 'ndc staff can review applications',
       pg_get_functiondef('public.ndc_review_application'::regproc) LIKE '%is_ndc_staff(%'
UNION ALL
SELECT 'ndc staff can manage centres',
       EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'ndc_centres' AND policyname = 'NDC staff manage all ndc centres')
UNION ALL
SELECT 'ndc staff can manage applications',
       EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'ndc_applications' AND policyname = 'NDC staff manage all ndc applications')
UNION ALL
SELECT 'profiles role allows ndc_staff',
       EXISTS (
         SELECT 1 FROM pg_constraint c
         WHERE c.conrelid = 'public.profiles'::regclass AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ILIKE '%ndc_staff%'
       )
       OR EXISTS (
         SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
         WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'role'
           AND t.typtype = 'e'
           AND EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid = t.oid AND e.enumlabel = 'ndc_staff')
       );
