-- ==============================================================================
-- Migration: Public NDC registration + admin-only approval
-- ------------------------------------------------------------------------------
-- Changes the "Become an NDC" flow so that ANYONE can register a centre — being
-- a member is no longer required.
--
--   * The applicant fills in their own full name, email and password on the
--     public /become-ndc page. The password is what they will later sign in
--     with. It is stored as a bcrypt hash (never plaintext).
--   * The application lands in ndc_applications as 'pending'. No login exists
--     yet, so they physically cannot sign in while it is "in process".
--   * ONLY a platform admin / NDC staff may review it. Headquarters can still
--     SEE applications submitted under them, but can no longer approve/reject.
--   * On approval the applicant's login account is created with the password
--     they chose, a profile (role 'ndc_operator') is made, and their centre is
--     created — so they can sign in immediately. On rejection no account is
--     created and their login keeps failing.
--
-- Run AFTER ndc_headquarters.sql and ndc_staff_role.sql. Idempotent.
-- ==============================================================================

BEGIN;

-- ── 0. Make sure profiles.role allows 'ndc_operator' ──────────────────────────
-- (Same guard used by ndc_operator_accounts.sql — harmless if already applied.)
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
  END IF;

  FOR r IN
    SELECT c.conname, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrole\M'
  LOOP
    IF r.def ILIKE '%ndc_operator%' THEN CONTINUE; END IF;
    IF position('''support''::text' IN r.def) = 0 THEN
      RAISE EXCEPTION 'STOPPED: constraint % limits roles in a way this script does not know. Send this to Claude: %',
        r.conname, r.def;
    END IF;
    v_new := replace(r.def, '''support''::text', '''support''::text, ''ndc_operator''::text');
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.profiles ADD CONSTRAINT %I %s', r.conname, v_new);
  END LOOP;
END $$;

-- ── 1. Applications table: allow anonymous applicants + store their login ─────
ALTER TABLE public.ndc_applications ALTER COLUMN applicant_id DROP NOT NULL;
ALTER TABLE public.ndc_applications ADD COLUMN IF NOT EXISTS applicant_name text;
ALTER TABLE public.ndc_applications ADD COLUMN IF NOT EXISTS applicant_email text;
ALTER TABLE public.ndc_applications ADD COLUMN IF NOT EXISTS applicant_password_hash text;

CREATE INDEX IF NOT EXISTS idx_ndc_apps_email ON public.ndc_applications(lower(applicant_email));

-- ── 2. Public RPC: submit an application (no sign-in required) ────────────────
DROP FUNCTION IF EXISTS public.ndc_submit_application(uuid, text, text, text, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.ndc_submit_application(
  p_headquarters_id uuid,
  p_name            text,
  p_applicant_name  text,
  p_applicant_email text,
  p_password        text,
  p_state           text    DEFAULT NULL,
  p_lga             text    DEFAULT NULL,
  p_address         text    DEFAULT NULL,
  p_capacity        integer DEFAULT NULL,
  p_phone           text    DEFAULT NULL,
  p_notes           text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_email  text := lower(trim(COALESCE(p_applicant_email, '')));
  v_name   text := NULLIF(trim(COALESCE(p_applicant_name, '')), '');
  v_centre text := NULLIF(trim(COALESCE(p_name, '')), '');
  v_pw     text := COALESCE(p_password, '');
  v_id     uuid;
BEGIN
  IF v_centre IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Your NDC name is required.');
  END IF;
  IF v_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Your full name is required.');
  END IF;
  IF v_email = '' OR position('@' IN v_email) = 0 OR length(v_email) < 5 THEN
    RETURN jsonb_build_object('success', false, 'message', 'A valid email is required.');
  END IF;
  IF length(v_pw) < 8 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Password must be at least 8 characters.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ndc_centres
    WHERE id = p_headquarters_id AND is_headquarters AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Select a valid headquarters.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ndc_applications
    WHERE lower(applicant_email) = v_email
      AND headquarters_id = p_headquarters_id
      AND status = 'pending'
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You already have a pending application for this headquarters.');
  END IF;

  INSERT INTO public.ndc_applications (
    applicant_id, applicant_name, applicant_email, applicant_password_hash,
    headquarters_id, proposed_name, state, lga, address, capacity, phone, notes
  ) VALUES (
    auth.uid(), v_name, v_email, extensions.crypt(v_pw, extensions.gen_salt('bf')),
    p_headquarters_id, v_centre,
    NULLIF(trim(COALESCE(p_state, '')), ''),
    NULLIF(trim(COALESCE(p_lga, '')), ''),
    NULLIF(trim(COALESCE(p_address, '')), ''),
    p_capacity,
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), '')
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object('success', true, 'application_id', v_id, 'status', 'pending');
END;
$function$;

REVOKE ALL ON FUNCTION public.ndc_submit_application(uuid, text, text, text, text, text, text, text, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ndc_submit_application(uuid, text, text, text, text, text, text, text, integer, text, text) TO anon, authenticated, service_role;

-- ── 3. Public RPC: let an applicant check their own status (email + password) ──
CREATE OR REPLACE FUNCTION public.ndc_lookup_applications(
  p_email    text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_pw    text := COALESCE(p_password, '');
  v_rows  jsonb;
BEGIN
  IF v_email = '' OR v_pw = '' THEN
    RETURN jsonb_build_object('success', true, 'applications', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT a.id, a.proposed_name, a.status, c.name AS headquarters_name,
           a.state, a.created_at
    FROM public.ndc_applications a
    LEFT JOIN public.ndc_centres c ON c.id = a.headquarters_id
    WHERE lower(a.applicant_email) = v_email
      AND a.applicant_password_hash IS NOT NULL
      AND a.applicant_password_hash = extensions.crypt(v_pw, a.applicant_password_hash)
  ) t;

  RETURN jsonb_build_object('success', true, 'applications', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.ndc_lookup_applications(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ndc_lookup_applications(text, text) TO anon, authenticated, service_role;

-- ── 4. Review RPC: platform admins / NDC staff only (HQ is read-only) ─────────
CREATE OR REPLACE FUNCTION public.ndc_review_application(
  p_application_id uuid,
  p_decision       text,
  p_notes          text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions'
AS $function$
DECLARE
  v_actor   uuid := auth.uid();
  v_app     public.ndc_applications%ROWTYPE;
  v_base    text;
  v_slug    text;
  v_suffix  integer := 1;
  v_centre  uuid;
  v_user    uuid;
  v_email   text;
  v_hash    text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_ndc_manager(v_actor) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only platform administrators can review NDC applications.');
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid decision.');
  END IF;

  SELECT * INTO v_app FROM public.ndc_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Application not found.');
  END IF;
  IF v_app.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'message', 'This application has already been reviewed.');
  END IF;

  IF p_decision = 'rejected' THEN
    UPDATE public.ndc_applications
    SET status = 'rejected', reviewed_by = v_actor, reviewed_at = now(),
        review_notes = NULLIF(trim(COALESCE(p_notes, '')), ''), updated_at = now()
    WHERE id = p_application_id;
    RETURN jsonb_build_object('success', true, 'status', 'rejected');
  END IF;

  -- ── Approved → make (or reuse) the applicant's login account ───────────────
  IF v_app.applicant_id IS NOT NULL THEN
    v_user := v_app.applicant_id;
  ELSE
    v_email := lower(trim(COALESCE(v_app.applicant_email, '')));
    v_hash  := v_app.applicant_password_hash;

    IF v_email = '' OR v_hash IS NULL THEN
      RETURN jsonb_build_object('success', false, 'message', 'This application has no login details.');
    END IF;

    SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_email LIMIT 1;

    IF v_user IS NULL THEN
      v_user := gen_random_uuid();

      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
        confirmation_token, recovery_token, email_change, email_change_token_new
      ) VALUES (
        '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
        v_email, v_hash, now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', COALESCE(v_app.applicant_name, '')),
        '', '', '', ''
      );

      INSERT INTO auth.identities (
        id, provider_id, user_id, identity_data, provider,
        last_sign_in_at, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), v_user::text, v_user,
        jsonb_build_object('sub', v_user::text, 'email', v_email),
        'email', now(), now(), now()
      );
    END IF;

    -- Profile: create as ndc_operator, or promote a plain member/consumer.
    INSERT INTO public.profiles (id, email, full_name, role, created_at, updated_at)
    VALUES (v_user, v_email, COALESCE(v_app.applicant_name, ''), 'ndc_operator', now(), now())
    ON CONFLICT (id) DO UPDATE SET
      email      = COALESCE(public.profiles.email, excluded.email),
      full_name  = COALESCE(NULLIF(public.profiles.full_name, ''), excluded.full_name),
      updated_at = now();

    UPDATE public.profiles
    SET role = 'ndc_operator', updated_at = now()
    WHERE id = v_user AND role::text IN ('member', 'consumer');
  END IF;

  -- ── Create the new centre under the chosen headquarters ─────────────────────
  v_base := trim(both '-' from regexp_replace(lower(v_app.proposed_name), '[^a-z0-9]+', '-', 'g'));
  IF v_base = '' THEN v_base := 'ndc'; END IF;
  v_slug := v_base;
  WHILE EXISTS (SELECT 1 FROM public.ndc_centres WHERE slug = v_slug) LOOP
    v_suffix := v_suffix + 1;
    v_slug := v_base || '-' || v_suffix::text;
  END LOOP;

  INSERT INTO public.ndc_centres (
    name, slug, operator_id, state, lga, address, capacity, status, is_headquarters, headquarters_id
  ) VALUES (
    v_app.proposed_name, v_slug, v_user, v_app.state, v_app.lga,
    v_app.address, v_app.capacity, 'active', false, v_app.headquarters_id
  ) RETURNING id INTO v_centre;

  UPDATE public.ndc_applications
  SET status = 'approved', reviewed_by = v_actor, reviewed_at = now(),
      review_notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      created_centre_id = v_centre, applicant_id = v_user,
      applicant_password_hash = NULL, updated_at = now()
  WHERE id = p_application_id;

  RETURN jsonb_build_object('success', true, 'status', 'approved', 'centre_id', v_centre, 'slug', v_slug);
END;
$function$;

REVOKE ALL ON FUNCTION public.ndc_review_application(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ndc_review_application(uuid, text, text) TO authenticated, service_role;

-- ── 5. Row Level Security ─────────────────────────────────────────────────────
-- Applicants with a login still see their own rows.
DROP POLICY IF EXISTS "Applicants view own ndc applications" ON public.ndc_applications;
CREATE POLICY "Applicants view own ndc applications" ON public.ndc_applications
  FOR SELECT TO authenticated USING (applicant_id = auth.uid());

-- A headquarters operator can still SEE the applications under their centre,
-- but approval/rejection now happens inside the RPC above (admins only).
DROP POLICY IF EXISTS "HQ operators view applications" ON public.ndc_applications;
CREATE POLICY "HQ operators view applications" ON public.ndc_applications
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.ndc_centres c
    WHERE c.id = ndc_applications.headquarters_id AND c.operator_id = auth.uid()
  ));

COMMIT;


-- ── 6. Check (every row should say ok = true) ─────────────────────────────────
SELECT 'public submit function exists' AS check_name,
       to_regprocedure('public.ndc_submit_application(uuid,text,text,text,text,text,text,text,integer,text,text)') IS NOT NULL AS ok
UNION ALL
SELECT 'lookup function exists',
       to_regprocedure('public.ndc_lookup_applications(text,text)') IS NOT NULL
UNION ALL
SELECT 'review is admin-only',
       pg_get_functiondef('public.ndc_review_application'::regproc) LIKE '%is_ndc_manager(%'
UNION ALL
SELECT 'applicant_id is nullable',
       EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'ndc_applications'
           AND column_name = 'applicant_id' AND is_nullable = 'YES'
       )
UNION ALL
SELECT 'login credential columns exist',
       COUNT(*) = 3
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ndc_applications'
         AND column_name IN ('applicant_name','applicant_email','applicant_password_hash');
