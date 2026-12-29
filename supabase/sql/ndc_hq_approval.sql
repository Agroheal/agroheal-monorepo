-- ==============================================================================
-- Migration: Headquarters can approve centre applications
-- ------------------------------------------------------------------------------
-- The company's model: the headquarters an applicant registered UNDER reviews
-- and approves the centre. Platform admins / NDC staff keep their override.
--
-- This restores HQ approval that ndc_public_registration.sql had taken away
-- (that migration made review admin-only). The account-creation logic for
-- public applicants (no applicant_id) is kept exactly as-is.
--
--   * Platform admin / NDC staff  → may review any application.
--   * Headquarters operator        → may review applications submitted under
--                                    their own headquarters (is_headquarters).
--
-- Run AFTER ndc_public_registration.sql and ndc_staff_role.sql. Idempotent.
-- ==============================================================================

BEGIN;

-- ── 1. Review RPC: HQ operator OR platform admin / NDC staff ──────────────────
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
  v_hq_op   uuid;
  v_base    text;
  v_slug    text;
  v_suffix  integer := 1;
  v_centre  uuid;
  v_user    uuid;
  v_email   text;
  v_hash    text;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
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

  -- Who may review: platform admins / NDC staff, OR the operator of the
  -- headquarters the application was submitted under.
  SELECT operator_id INTO v_hq_op FROM public.ndc_centres WHERE id = v_app.headquarters_id;
  IF NOT (public.is_ndc_manager(v_actor) OR v_hq_op = v_actor) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only the headquarters or a platform administrator can review this application.');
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

COMMIT;


-- ── 2. Check (every row should say ok = true) ─────────────────────────────────
SELECT 'review allows headquarters' AS check_name,
       pg_get_functiondef('public.ndc_review_application'::regproc) LIKE '%v_hq_op = v_actor%' AS ok
UNION ALL
SELECT 'review still allows admins / NDC staff',
       pg_get_functiondef('public.ndc_review_application'::regproc) LIKE '%is_ndc_manager(%';
