-- ============================================================================
-- NDC Operator accounts (28 Dec 2026)
--
-- The admin creates an NDC centre directly in the NDC section and types the
-- operator's name + email right there. This script gives the admin console the
-- one helper it needs to turn that email into a working, standalone login —
-- NO member account, NO invite email, NO onboarding file.
--
--   * public.admin_create_ndc_operator(email, full_name) -> profile id
--       - creates the auth user (password defaults to '1234567890')
--       - profiles.role is set to 'ndc_operator'
--       - if the email already exists it is reused (idempotent)
--   * Only an admin / super_admin / ndc_staff may call it.
--
-- The operator then signs in with their email + password at the normal login
-- page and lands on the NDC console (ndc_centres.operator_id = their user id).
--
-- Safe to run more than once. Runs as one transaction.
-- ============================================================================

BEGIN;

-- ── 0. Allow 'ndc_operator' in profiles.role ─────────────────────────────────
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
    EXECUTE format('ALTER TYPE %s ADD VALUE IF NOT EXISTS %L', v_type, 'ndc_operator');
    RAISE NOTICE '0. Role enum % now allows ndc_operator', v_type;
  END IF;

  FOR r IN
    SELECT c.conname, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrole\M'
  LOOP
    IF r.def ILIKE '%ndc_operator%' THEN
      CONTINUE;
    END IF;
    IF position('''support''::text' IN r.def) = 0 THEN
      RAISE EXCEPTION 'STOPPED: constraint % limits roles in a way this script does not know. Send this to Claude: %',
        r.conname, r.def;
    END IF;
    v_new := replace(r.def, '''support''::text', '''support''::text, ''ndc_operator''::text');
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.profiles ADD CONSTRAINT %I %s', r.conname, v_new);
    RAISE NOTICE '0. Constraint % now allows ndc_operator', r.conname;
  END LOOP;
END $$;


-- ── 1. Helper: is this account an NDC operator? ──────────────────────────────
CREATE OR REPLACE FUNCTION public.is_ndc_operator(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role::text = 'ndc_operator'
  );
$$;
REVOKE ALL ON FUNCTION public.is_ndc_operator(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ndc_operator(uuid) TO authenticated, service_role;


-- ── 2. Create (or reuse) a standalone NDC operator login ──────────────────────
CREATE OR REPLACE FUNCTION public.admin_create_ndc_operator(
  p_email     text,
  p_full_name text DEFAULT NULL,
  p_password  text DEFAULT '1234567890'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name  text := nullif(trim(coalesce(p_full_name, '')), '');
  v_id    uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_ndc_manager(v_actor) THEN
    RAISE EXCEPTION 'Not authorized to create NDC operator accounts';
  END IF;

  IF v_email = '' OR position('@' IN v_email) = 0 THEN
    RAISE EXCEPTION 'A valid operator email is required';
  END IF;

  -- Reuse an existing auth user with this email if there is one.
  SELECT id INTO v_id FROM auth.users WHERE lower(email) = v_email LIMIT 1;

  IF v_id IS NULL THEN
    v_id := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change, email_change_token_new
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
      v_email, extensions.crypt(p_password, extensions.gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', coalesce(v_name, '')),
      '', '', '', ''
    );

    INSERT INTO auth.identities (
      id, provider_id, user_id, identity_data, provider,
      last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(), v_id::text, v_id,
      jsonb_build_object('sub', v_id::text, 'email', v_email),
      'email', now(), now(), now()
    );
  END IF;

  -- The on-signup trigger may have already created a profiles row; upsert it.
  INSERT INTO public.profiles (id, email, full_name, role, created_at, updated_at)
  VALUES (v_id, v_email, coalesce(v_name, ''), 'ndc_operator', now(), now())
  ON CONFLICT (id) DO UPDATE SET
    role       = 'ndc_operator',
    email      = coalesce(public.profiles.email, excluded.email),
    full_name  = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
    updated_at = now();

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_create_ndc_operator(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_ndc_operator(text, text, text) TO authenticated, service_role;

COMMIT;


-- ── 3. Check (every row should say ok = true) ────────────────────────────────
SELECT 'operator helper exists' AS check_name,
       to_regprocedure('public.is_ndc_operator(uuid)') IS NOT NULL
   AND to_regprocedure('public.admin_create_ndc_operator(text,text,text)') IS NOT NULL AS ok
UNION ALL
SELECT 'profiles role allows ndc_operator',
       EXISTS (
         SELECT 1 FROM pg_constraint c
         WHERE c.conrelid = 'public.profiles'::regclass AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ILIKE '%ndc_operator%'
       )
       OR EXISTS (
         SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
         WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'role'
           AND t.typtype = 'e'
           AND EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid = t.oid AND e.enumlabel = 'ndc_operator')
       );
