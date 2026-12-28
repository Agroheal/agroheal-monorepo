-- ==============================================================================
-- Migration: NDC headquarters + operator registration & HQ approval
-- ------------------------------------------------------------------------------
-- Implements the "Become an NDC" flow:
--   * A *headquarters* is an NDC centre the platform admin created
--     (`ndc_centres.is_headquarters = true`).
--   * A member applies to register a new NDC under a chosen headquarters
--     (a `ndc_applications` row, status 'pending').
--   * The headquarters the applicant chose reviews it; approving creates the
--     new `ndc_centres` row (operator = applicant, headquarters_id = HQ).
--
-- Run AFTER marketplace_schema.sql. Idempotent and additive.
-- ==============================================================================

-- ── 1. Headquarters columns on ndc_centres ────────────────────────────────────
ALTER TABLE public.ndc_centres ADD COLUMN IF NOT EXISTS is_headquarters boolean NOT NULL DEFAULT false;
ALTER TABLE public.ndc_centres ADD COLUMN IF NOT EXISTS headquarters_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ndc_centres_hq_fkey') THEN
    ALTER TABLE public.ndc_centres
      ADD CONSTRAINT ndc_centres_hq_fkey
      FOREIGN KEY (headquarters_id) REFERENCES public.ndc_centres(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Every centre the admin has created so far is a top-level headquarters.
-- Guarded so it never flips sub-centres (which carry a headquarters_id).
UPDATE public.ndc_centres
SET is_headquarters = true
WHERE is_headquarters = false AND headquarters_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_ndc_centres_hq ON public.ndc_centres(headquarters_id);
CREATE INDEX IF NOT EXISTS idx_ndc_centres_is_hq ON public.ndc_centres(is_headquarters) WHERE is_headquarters;

-- ── 2. Applications table ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ndc_applications (
  id                uuid DEFAULT gen_random_uuid() NOT NULL,
  applicant_id      uuid NOT NULL,
  headquarters_id   uuid NOT NULL,
  proposed_name     text NOT NULL,
  state             text,
  lga               text,
  address           text,
  capacity          integer,
  phone             text,
  notes             text,
  status            text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','approved','rejected')),
  reviewed_by       uuid,
  reviewed_at       timestamptz,
  review_notes      text,
  created_centre_id uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ndc_applications_pkey PRIMARY KEY (id),
  CONSTRAINT ndc_applications_applicant_fkey FOREIGN KEY (applicant_id)     REFERENCES public.profiles(id)    ON DELETE CASCADE,
  CONSTRAINT ndc_applications_hq_fkey        FOREIGN KEY (headquarters_id)  REFERENCES public.ndc_centres(id) ON DELETE CASCADE,
  CONSTRAINT ndc_applications_reviewer_fkey  FOREIGN KEY (reviewed_by)      REFERENCES public.profiles(id)    ON DELETE SET NULL,
  CONSTRAINT ndc_applications_centre_fkey    FOREIGN KEY (created_centre_id) REFERENCES public.ndc_centres(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ndc_apps_applicant ON public.ndc_applications(applicant_id);
CREATE INDEX IF NOT EXISTS idx_ndc_apps_hq        ON public.ndc_applications(headquarters_id);
CREATE INDEX IF NOT EXISTS idx_ndc_apps_status    ON public.ndc_applications(status);

-- ── 3. Row Level Security ─────────────────────────────────────────────────────
ALTER TABLE public.ndc_applications ENABLE ROW LEVEL SECURITY;

-- Applicant sees their own applications.
DROP POLICY IF EXISTS "Applicants view own ndc applications" ON public.ndc_applications;
CREATE POLICY "Applicants view own ndc applications" ON public.ndc_applications
  FOR SELECT TO authenticated USING (applicant_id = auth.uid());

-- A headquarters operator sees applications submitted to their centre.
DROP POLICY IF EXISTS "HQ operators view applications" ON public.ndc_applications;
CREATE POLICY "HQ operators view applications" ON public.ndc_applications
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.ndc_centres c
    WHERE c.id = ndc_applications.headquarters_id AND c.operator_id = auth.uid()
  ));

-- Admins manage all applications.
DROP POLICY IF EXISTS "Admins manage all ndc applications" ON public.ndc_applications;
CREATE POLICY "Admins manage all ndc applications" ON public.ndc_applications
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- Writes happen only through the RPCs below (no INSERT/UPDATE policies).

-- ── 4. Atomic RPC: submit an application ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ndc_submit_application(
  p_headquarters_id uuid,
  p_name            text,
  p_state           text DEFAULT NULL,
  p_lga             text DEFAULT NULL,
  p_address         text DEFAULT NULL,
  p_capacity        integer DEFAULT NULL,
  p_phone           text DEFAULT NULL,
  p_notes           text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_hq    public.ndc_centres%ROWTYPE;
  v_name  text := NULLIF(trim(COALESCE(p_name, '')), '');
  v_id    uuid;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;
  IF v_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Proposed centre name is required.');
  END IF;

  SELECT * INTO v_hq FROM public.ndc_centres
  WHERE id = p_headquarters_id AND is_headquarters AND status = 'active';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Select a valid headquarters.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ndc_applications
    WHERE applicant_id = v_actor AND headquarters_id = p_headquarters_id AND status = 'pending'
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You already have a pending application for this headquarters.');
  END IF;

  INSERT INTO public.ndc_applications (
    applicant_id, headquarters_id, proposed_name, state, lga, address, capacity, phone, notes
  ) VALUES (
    v_actor, p_headquarters_id, v_name,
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

-- ── 5. Atomic RPC: HQ (or admin) reviews an application ───────────────────────
CREATE OR REPLACE FUNCTION public.ndc_review_application(
  p_application_id uuid,
  p_decision       text,
  p_notes          text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor  uuid := auth.uid();
  v_app    public.ndc_applications%ROWTYPE;
  v_hq_op  uuid;
  v_base   text;
  v_slug   text;
  v_suffix integer := 1;
  v_centre uuid;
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

  SELECT operator_id INTO v_hq_op FROM public.ndc_centres WHERE id = v_app.headquarters_id;
  IF NOT public.is_admin(v_actor) AND v_hq_op IS DISTINCT FROM v_actor THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only the headquarters can review this application.');
  END IF;

  IF p_decision = 'rejected' THEN
    UPDATE public.ndc_applications
    SET status = 'rejected', reviewed_by = v_actor, reviewed_at = now(),
        review_notes = NULLIF(trim(COALESCE(p_notes, '')), ''), updated_at = now()
    WHERE id = p_application_id;
    RETURN jsonb_build_object('success', true, 'status', 'rejected');
  END IF;

  -- Approved → create the new centre under this headquarters.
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
    v_app.proposed_name, v_slug, v_app.applicant_id, v_app.state, v_app.lga,
    v_app.address, v_app.capacity, 'active', false, v_app.headquarters_id
  ) RETURNING id INTO v_centre;

  UPDATE public.ndc_applications
  SET status = 'approved', reviewed_by = v_actor, reviewed_at = now(),
      review_notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      created_centre_id = v_centre, updated_at = now()
  WHERE id = p_application_id;

  RETURN jsonb_build_object('success', true, 'status', 'approved', 'centre_id', v_centre, 'slug', v_slug);
END;
$function$;

-- ── 6. Execute privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.ndc_submit_application(uuid, text, text, text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ndc_review_application(uuid, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.ndc_submit_application(uuid, text, text, text, text, integer, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ndc_review_application(uuid, text, text) TO authenticated, service_role;
