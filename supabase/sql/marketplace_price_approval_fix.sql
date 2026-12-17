-- ==============================================================================
-- Migration: products are on sale ONLY after an admin approves the prices
-- (2026-12-17). Safe to re-run.
--
-- Business rule: the supplier proposes a price, data management agrees it,
-- and the admin approves both the supplier price and the marketplace price
-- before the product can be sold.
--
-- Problem: the public "can view" rule and checkout only checked that some
-- price existed (supplier_price set, price above 0). They never checked
-- price_status = 'approved'. A product whose price was re-proposed or
-- rejected stayed on sale.
-- ==============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'marketplace_products' AND column_name = 'price_status'
  ) THEN
    RAISE EXCEPTION 'marketplace_v2_flow.sql has not been applied (no price_status column). Run it first.';
  END IF;
END $$;

-- What is on sale right now WITHOUT approval (shown before the fix)
SELECT 'BEFORE: on sale without approval' AS info, count(*) AS products
FROM public.marketplace_products p
WHERE p.status = 'active' AND p.supplier_price IS NOT NULL AND p.price_per_unit > 0
  AND p.price_status IS DISTINCT FROM 'approved';

-- 1. Public visibility: approved prices + verified stall only.
DROP POLICY IF EXISTS "Public can view active products" ON public.marketplace_products;
CREATE POLICY "Public can view active products" ON public.marketplace_products
  FOR SELECT TO public USING (
    status = 'active'
    AND price_status = 'approved'
    AND supplier_price IS NOT NULL
    AND price_per_unit > 0
    AND EXISTS (
      SELECT 1 FROM public.marketplace_stalls s
      WHERE s.id = marketplace_products.stall_id AND s.verification_status = 'verified'
    )
  );

-- 2. Checkout: refuse any product whose prices are not approved.
--    Patches the LIVE function in place (same approach as payment_security_hardening.sql).
DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
  v_old_check text := 'v_product.status <> ''active'' OR v_product.supplier_price IS NULL';
  v_new_check text := 'v_product.status <> ''active'' OR v_product.price_status IS DISTINCT FROM ''approved'' OR v_product.supplier_price IS NULL';
BEGIN
  FOR r IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'marketplace_create_checkout'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    IF position('price_status IS DISTINCT FROM ''approved''' IN v_def) > 0 THEN
      RAISE NOTICE '2. marketplace_create_checkout already checks approval';
    ELSIF position(v_old_check IN v_def) > 0 THEN
      v_new := replace(v_def, v_old_check, v_new_check);
      EXECUTE v_new;
      RAISE NOTICE '2. marketplace_create_checkout now refuses unapproved products';
    ELSE
      RAISE WARNING '2. Could not find the product check in marketplace_create_checkout — send this message to the developer';
    END IF;
  END LOOP;
END $$;

-- Verification
SELECT 'AFTER: public rule requires approval' AS info,
       (SELECT count(*) FROM pg_policies
        WHERE tablename = 'marketplace_products' AND policyname = 'Public can view active products'
          AND qual ILIKE '%price_status%approved%') = 1 AS ok
UNION ALL
SELECT 'AFTER: checkout requires approval',
       bool_and(pg_get_functiondef(p.oid) ILIKE '%price_status IS DISTINCT FROM ''approved''%')
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'marketplace_create_checkout';
