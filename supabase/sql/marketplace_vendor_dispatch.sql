-- ==============================================================================
-- Migration: Producer hand-off ("goods dropped") + NDC checked timestamp
-- ------------------------------------------------------------------------------
-- Adds the missing producer step: after the buyer's deposit is paid, the vendor
-- marks the goods as dropped/dispatched (status → 'dispatched', dispatched_at
-- stamped). The NDC can then verify the receipt (which already stamps
-- ndc_inspected_at). Nothing else changes.
--
-- Run AFTER marketplace_delivery_fee.sql and marketplace_staff_role.sql.
-- Safe to re-run (idempotent). The NDC-inspect change is applied by patching the
-- LIVE definition so it never reverts the Marketplace-Staff access added earlier.
-- ==============================================================================

BEGIN;

-- ── 0. Make sure the timestamp column exists ─────────────────────────────────
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;

-- ── 1. Producer marks the goods as dropped ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.marketplace_vendor_dispatch(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_order public.marketplace_orders%ROWTYPE;
  v_owner uuid;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  SELECT owner_id INTO v_owner FROM public.marketplace_stalls WHERE id = v_order.stall_id;
  IF NOT public.is_marketplace_manager(v_actor) AND v_owner <> v_actor THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only the vendor can mark this order as dropped.');
  END IF;

  IF v_order.status <> 'paid' THEN
    RETURN jsonb_build_object('success', false,
      'message', 'This order can no longer be marked as dropped.', 'status', v_order.status);
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'dispatched', dispatched_at = now(), updated_at = now()
  WHERE id = p_order_id;

  PERFORM public.marketplace__event(p_order_id, 'vendor_dispatched',
    'The vendor marked the goods as dropped — awaiting the NDC to check them.');

  RETURN jsonb_build_object('success', true, 'status', 'dispatched');
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_vendor_dispatch(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_vendor_dispatch(uuid) TO authenticated, service_role;

-- ── 2. NDC inspect now also accepts orders the vendor has dropped ────────────
-- Patch the LIVE function: only the "awaiting delivery" status guard changes, so
-- the Marketplace-Staff access added by marketplace_staff_role.sql is preserved.
DO $$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'marketplace_ndc_inspect';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'marketplace_ndc_inspect not found. Nothing changed.';
  END IF;

  IF position('''dispatched''' IN v_def) > 0 THEN
    RAISE NOTICE '2. marketplace_ndc_inspect already accepts dispatched orders';
    RETURN;
  END IF;

  v_new := replace(v_def, 'v_order.status <> ''paid''', 'v_order.status NOT IN (''paid'', ''dispatched'')');
  IF v_new = v_def THEN
    RAISE EXCEPTION 'STOPPED: marketplace_ndc_inspect has no "v_order.status <> ''paid''" guard. Send this to Claude. Nothing changed.';
  END IF;

  EXECUTE v_new;
  RAISE NOTICE '2. marketplace_ndc_inspect now accepts dispatched orders';
END $$;

COMMIT;


-- ── 3. Check (every row should say ok = true) ────────────────────────────────
SELECT 'dispatch RPC exists' AS check_name,
       to_regprocedure('public.marketplace_vendor_dispatch(uuid)') IS NOT NULL AS ok
UNION ALL
SELECT 'NDC inspect accepts dispatched orders',
       pg_get_functiondef('public.marketplace_ndc_inspect'::regproc) LIKE '%''dispatched''%'
UNION ALL
SELECT 'NDC inspect still allows Marketplace Staff',
       pg_get_functiondef('public.marketplace_ndc_inspect'::regproc) LIKE '%is_marketplace_manager(%';
