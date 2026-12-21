-- ==============================================================================
-- Green Card Marketplace — TEST seed data
-- ------------------------------------------------------------------------------
-- Run this ONLY on the dedicated TEST Supabase project, and ONLY AFTER:
--   1) supabase/sql/full_schema_dump.sql    (base: profiles, wallet_ledger, is_admin, ...)
--   2) supabase/sql/marketplace_schema.sql  (marketplace tables + escrow RPCs)
--   3) supabase/sql/marketplace_v2_flow.sql (price approval, state_prices, checkout RPCs)
-- and AFTER you have signed up the test accounts below through the app UI.
--
-- Why sign up first? `profiles.id` references `auth.users(id)`, so a profile row
-- (and its auth user) must exist before a stall/NDC can be attached to it. The
-- app's sign-up trigger (`create_profile_on_signup`) creates the profile for you.
--
-- Replace the three emails below with the emails you actually signed up with.
-- This script is idempotent — safe to re-run.
-- ==============================================================================

DO $$
DECLARE
  v_producer_email text := 'producer@test.local';   -- ← REPLACE with your producer account
  v_ndc_email      text := 'ndc@test.local';         -- ← REPLACE with your NDC operator account
  v_producer_id    uuid;
  v_ndc_id         uuid;
  v_stall_id       uuid;
BEGIN
  -- ── Resolve producer ────────────────────────────────────────────────────────
  SELECT id INTO v_producer_id FROM public.profiles WHERE lower(email) = lower(v_producer_email) LIMIT 1;
  IF v_producer_id IS NULL THEN
    RAISE EXCEPTION 'No profile found for producer email "%". Sign that account up in the app, then set v_producer_email here.', v_producer_email;
  END IF;

  -- ── Verified, organic stall ─────────────────────────────────────────────────
  INSERT INTO public.marketplace_stalls
    (owner_id, stall_type, display_name, slug, tier, bio, state, lga, address, verification_status, organic_cert_ref)
  VALUES
    (v_producer_id, 'individual_farmer', 'Test Organic Farm', 'test-organic-farm', 'organic',
     'Seed producer for local testing.', 'Ogun', 'Abeokuta North', 'Test Farm Road',
     'verified', 'TEST-CERT-0001')
  ON CONFLICT (slug) DO UPDATE
    SET owner_id            = EXCLUDED.owner_id,
        verification_status = 'verified',
        tier                = 'organic',
        updated_at          = now()
  RETURNING id INTO v_stall_id;

  -- ── Active product listings (approved, with per-state prices) ───────────────
  -- price_per_unit = buyer price (base state); supplier_price = what the farmer gets.
  -- state_prices = the states this listing is sold in, each with its own price.
  INSERT INTO public.marketplace_products
    (stall_id, name, slug, description, category, tier, unit, price_per_unit, supplier_price,
     price_status, state_prices, available_quantity, harvest_schedule, images, status)
  VALUES
    (v_stall_id, 'Test Tomatoes', 'test-tomatoes', 'Seed listing for local testing.', 'vegetables', 'organic', 'kg', 1200, 1000,
     'approved', '[{"state":"Ogun","price":1200},{"state":"Lagos","price":1300}]'::jsonb, 500, 'Weekly',   '[]'::jsonb, 'active'),
    (v_stall_id, 'Test Maize',    'test-maize',    'Seed listing for local testing.', 'grains',     'organic', 'kg',  900,  750,
     'approved', '[{"state":"Ogun","price":900},{"state":"Lagos","price":950},{"state":"Oyo","price":880}]'::jsonb, 1000, 'Seasonal', '[]'::jsonb, 'active'),
    (v_stall_id, 'Test Peppers',  'test-peppers',  'Seed listing for local testing.', 'vegetables', 'organic', 'kg', 1500, 1250,
     'approved', '[{"state":"Ogun","price":1500},{"state":"Lagos","price":1600}]'::jsonb, 300, 'Weekly',   '[]'::jsonb, 'active')
  ON CONFLICT (stall_id, slug) DO UPDATE
    SET price_per_unit     = EXCLUDED.price_per_unit,
        supplier_price     = EXCLUDED.supplier_price,
        price_status       = 'approved',
        state_prices       = EXCLUDED.state_prices,
        available_quantity = EXCLUDED.available_quantity,
        status             = 'active',
        updated_at         = now();

  -- ── Transparency upload ─────────────────────────────────────────────────────
  INSERT INTO public.marketplace_stall_standards (stall_id, doc_type, file_url, notes, uploaded_by)
  SELECT v_stall_id, 'standard', 'https://example.com/test-cert.pdf', 'Seed transparency doc.', v_producer_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.marketplace_stall_standards
    WHERE stall_id = v_stall_id AND file_url = 'https://example.com/test-cert.pdf'
  );

  -- ── NDC centres — one per state the listings are sold in (optional) ─────────
  -- Buyers pick a pickup centre in each state they order from, so seed one in
  -- every state used by the state_prices above (Ogun + Lagos).
  SELECT id INTO v_ndc_id FROM public.profiles WHERE lower(email) = lower(v_ndc_email) LIMIT 1;
  IF v_ndc_id IS NOT NULL THEN
    INSERT INTO public.ndc_centres (name, slug, operator_id, state, lga, address, capacity, status)
    VALUES
      ('Test NDC Centre',        'test-ndc-centre',        v_ndc_id, 'Lagos', 'Ikeja',    'Test NDC Address, Ikeja',    1000, 'active'),
      ('Test NDC Centre — Ogun', 'test-ndc-centre-ogun',   v_ndc_id, 'Ogun',  'Abeokuta', 'Test NDC Address, Abeokuta', 1000, 'active')
    ON CONFLICT (slug) DO UPDATE
      SET operator_id = EXCLUDED.operator_id,
          state       = EXCLUDED.state,
          status      = 'active';
  ELSE
    RAISE NOTICE 'NDC operator email "%" not found — NDC centre seed skipped.', v_ndc_email;
  END IF;

  RAISE NOTICE 'Marketplace seed complete. Stall slug = test-organic-farm (id = %)', v_stall_id;
END $$;
