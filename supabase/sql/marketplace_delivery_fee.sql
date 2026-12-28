-- ==============================================================================
-- Migration: Green Card Marketplace — NDC delivery fee
-- ------------------------------------------------------------------------------
-- Run AFTER marketplace_v2_flow.sql. Safe to re-run (idempotent). Additive only.
--
-- Agreed rule (Dec 2026):
--   When the NDC inspects a delivery it enters the DELIVERY (logistics) FEE in the
--   same action as accepting the goods. The buyer's remaining balance is LOCKED
--   until that fee is set — the "Pay balance" action is not active before then.
--
--   The buyer pays the fee ON TOP of the 90% balance. At settlement the producer
--   is paid the agreed supplier price, and (margin + delivery fee) is split by the
--   admin-entered margin percentages (NDC / Company / Matrix / Ecosystem).
--
--   Buyer pays now = total - deposit + forfeited + delivery_fee.
-- ==============================================================================

-- ── 1. Column: when the fee was entered (gates the balance payment) ───────────
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS delivery_fee_set_at timestamptz;

-- Existing accepted/completed orders predate the new rule; treat the moment they
-- were inspected as "fee set" so they are not blocked from completing.
UPDATE public.marketplace_orders
SET delivery_fee_set_at = COALESCE(ndc_inspected_at, updated_at)
WHERE delivery_fee_set_at IS NULL
  AND status IN ('delivered', 'completed');

-- ── 2. NDC inspection now takes the delivery fee (same step as Verify) ────────
-- Signature changes (adds p_delivery_fee), so drop the old 3-arg function first.
DROP FUNCTION IF EXISTS public.marketplace_ndc_inspect(uuid, boolean, text);

CREATE OR REPLACE FUNCTION public.marketplace_ndc_inspect(
  p_order_id uuid, p_accept boolean, p_note text DEFAULT NULL, p_delivery_fee numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_order public.marketplace_orders%ROWTYPE;
  v_owner uuid;
  v_note  text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_fee   numeric;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;
  SELECT owner_id INTO v_owner FROM public.marketplace_stalls WHERE id = v_order.stall_id;

  IF NOT public.is_admin(v_actor) THEN
    IF NOT EXISTS (SELECT 1 FROM public.ndc_centres WHERE id = v_order.ndc_id AND operator_id = v_actor) THEN
      RETURN jsonb_build_object('success', false, 'message', 'Only this order''s NDC operator can inspect it.');
    END IF;
    IF v_actor = v_order.buyer_id OR v_actor = v_owner THEN
      RETURN jsonb_build_object('success', false, 'message', 'You cannot inspect an order you are part of.');
    END IF;
  END IF;

  IF v_order.status <> 'paid' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only orders awaiting delivery can be inspected.', 'status', v_order.status);
  END IF;

  IF p_accept THEN
    IF p_delivery_fee IS NULL OR p_delivery_fee < 0 THEN
      RETURN jsonb_build_object('success', false, 'message', 'Enter the delivery fee before accepting the goods.');
    END IF;
    v_fee := round(p_delivery_fee, 2);

    UPDATE public.marketplace_orders
    SET status = 'delivered', ndc_inspected_at = now(), ndc_inspected_by = v_actor,
        delivery_fee = v_fee, delivery_fee_set_at = now(),
        balance_due_at = now() + interval '48 hours', updated_at = now()
    WHERE id = p_order_id;
    PERFORM public.marketplace__event(p_order_id, 'ndc_accepted',
      'The NDC confirmed quantity and quality. Pay the balance of ₦'
        || to_char(v_order.total - v_order.escrow_upfront + v_fee, 'FM999G999G990D00')
        || ' (includes a ₦' || to_char(v_fee, 'FM999G999G990D00') || ' delivery fee) within 48 hours to collect your goods.'
        || COALESCE(' Note: ' || v_note, ''),
      round(v_order.total - v_order.escrow_upfront + v_fee, 2));
    RETURN jsonb_build_object('success', true, 'status', 'delivered', 'delivery_fee', v_fee);
  END IF;

  IF v_note IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Please give the reason for rejecting the goods.');
  END IF;
  UPDATE public.marketplace_orders
  SET status = 'disputed', replacement_status = 'awaiting_vendor', rejection_reason = v_note,
      ndc_inspected_at = now(), ndc_inspected_by = v_actor, updated_at = now()
  WHERE id = p_order_id;
  PERFORM public.marketplace__event(p_order_id, 'ndc_rejected',
    'The NDC rejected the goods: ' || v_note || '. Waiting for the vendor to offer a replacement.');
  RETURN jsonb_build_object('success', true, 'status', 'disputed');
END;
$function$;

-- ── 3. Late-payment message now includes the delivery fee ─────────────────────
CREATE OR REPLACE FUNCTION public.marketplace__apply_overdue(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order   public.marketplace_orders%ROWTYPE;
  v_elapsed numeric;
  v_days    int;
  v_target  numeric;
  v_delta   numeric;
  v_due     numeric;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'delivered' OR v_order.balance_due_at IS NULL
     OR now() <= v_order.balance_due_at THEN
    RETURN;
  END IF;

  v_elapsed := extract(epoch FROM (now() - v_order.balance_due_at)) / 86400.0;
  v_days    := LEAST(10, ceil(v_elapsed)::int);
  v_target  := CASE WHEN v_days >= 10 THEN v_order.escrow_upfront
                    ELSE round(v_order.escrow_upfront * 0.10 * v_days, 2) END;
  v_delta   := round(v_target - v_order.forfeited_amount, 2);

  IF v_delta > 0 THEN
    INSERT INTO public.marketplace_escrow_ledger
      (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
    VALUES
      (p_order_id, 'FORFEIT', v_delta, round(v_order.escrow_upfront - v_target, 2), NULL, 'FORFEITED',
       'MKT-FORFEIT-' || p_order_id || '-D' || v_days,
       'Late balance: day ' || v_days || ' deposit deduction to company', 'company');

    UPDATE public.marketplace_orders
    SET forfeited_amount = v_target, updated_at = now()
    WHERE id = p_order_id;

    v_due := round(v_order.total - v_order.escrow_upfront + v_target + COALESCE(v_order.delivery_fee, 0), 2);
    PERFORM public.marketplace__event(
      p_order_id, 'deposit_deduction',
      'Balance overdue (day ' || v_days || '): ₦' || to_char(v_delta, 'FM999G999G990D00')
        || ' of your deposit has been deducted. Amount now due: ₦' || to_char(v_due, 'FM999G999G990D00') || '.',
      v_delta);
  END IF;

  IF v_elapsed >= 10 THEN
    PERFORM public.marketplace__forfeit_and_cancel(
      p_order_id, 'balance not paid within 10 days of the deadline', true);
  END IF;
END;
$function$;

-- ── 4. Settlement: fee locked until set; split (margin + fee) by margin config ─
CREATE OR REPLACE FUNCTION public.marketplace_confirm_balance(
  p_order_id uuid, p_payment_reference text, p_amount_paid numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order    public.marketplace_orders%ROWTYPE;
  v_owner    uuid;
  v_operator uuid;
  v_due      numeric;
  v_margin   numeric;
  v_rec      record;
  v_share    numeric;
  v_assigned numeric := 0;
  v_bucket   text;
BEGIN
  IF p_payment_reference IS NULL OR length(trim(p_payment_reference)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Payment reference required.');
  END IF;

  PERFORM public.marketplace__apply_overdue(p_order_id);

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;
  IF v_order.balance_reference = p_payment_reference THEN
    RETURN jsonb_build_object('success', true, 'message', 'Balance already confirmed.', 'status', v_order.status);
  END IF;
  IF EXISTS (SELECT 1 FROM public.marketplace_orders
             WHERE balance_reference = p_payment_reference OR payment_reference = p_payment_reference)
     OR EXISTS (SELECT 1 FROM public.marketplace_checkout_groups WHERE payment_reference = p_payment_reference) THEN
    RETURN jsonb_build_object('success', false, 'message', 'This payment has already been used.');
  END IF;

  -- The balance is only payable once the NDC has entered the delivery fee.
  IF v_order.status <> 'delivered' OR v_order.delivery_fee_set_at IS NULL THEN
    PERFORM public.marketplace__credit_wallet(
      v_order.buyer_id, p_amount_paid, 'MARKETPLACE_REFUND', 'MKT-LATEPAY-' || p_payment_reference,
      'Marketplace balance received for order ' || v_order.order_number
        || ' that is not yet payable (' || v_order.status || ')');
    RETURN jsonb_build_object('success', false, 'status', v_order.status,
      'message', 'This order cannot be paid yet. Your payment was credited to your wallet.');
  END IF;

  v_due := round(v_order.total - v_order.escrow_upfront + v_order.forfeited_amount + COALESCE(v_order.delivery_fee, 0), 2);
  IF COALESCE(p_amount_paid, 0) + 0.01 < v_due THEN
    RETURN jsonb_build_object('success', false, 'message', 'Paid amount is less than the balance due.', 'due', v_due);
  END IF;

  SELECT owner_id INTO v_owner FROM public.marketplace_stalls WHERE id = v_order.stall_id;
  SELECT operator_id INTO v_operator FROM public.ndc_centres WHERE id = v_order.ndc_id;

  -- 1. Supplier gets the agreed supplier price
  PERFORM public.marketplace__credit_wallet(
    v_owner, v_order.supplier_total, 'MARKETPLACE_SALE', 'MKT-PAY-SUP-' || p_order_id,
    'Marketplace sale ' || v_order.order_number);
  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
  VALUES
    (p_order_id, 'PAYOUT', v_order.supplier_total, NULL, v_owner, 'RELEASED',
     'MKT-PAY-SUP-' || p_order_id, 'Supplier payout to wallet', 'supplier');

  -- 2. (margin + delivery fee) split by the admin-entered percentages
  v_margin := round(v_order.total - v_order.supplier_total + COALESCE(v_order.delivery_fee, 0), 2);
  IF v_margin > 0 THEN
    FOR v_rec IN SELECT bucket, percent FROM public.marketplace_margin_config WHERE percent > 0 ORDER BY bucket LOOP
      v_share := round(v_margin * v_rec.percent / 100, 2);
      CONTINUE WHEN v_share <= 0;
      v_bucket := v_rec.bucket;
      IF v_bucket = 'ndc' THEN
        IF v_operator IS NOT NULL THEN
          PERFORM public.marketplace__credit_wallet(
            v_operator, v_share, 'MARKETPLACE_NDC_SHARE', 'MKT-PAY-NDC-' || p_order_id,
            'NDC share for marketplace order ' || v_order.order_number);
        ELSE
          v_bucket := 'unallocated';  -- centre has no operator to pay
        END IF;
      END IF;
      INSERT INTO public.marketplace_escrow_ledger
        (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
      VALUES
        (p_order_id, 'PAYOUT', v_share, NULL, CASE WHEN v_bucket = 'ndc' THEN v_operator END, 'RELEASED',
         'MKT-PAY-' || upper(v_rec.bucket) || '-' || p_order_id,
         'Margin share (' || v_rec.percent || '%) to ' || v_bucket, v_bucket);
      v_assigned := v_assigned + v_share;
    END LOOP;

    IF round(v_margin - v_assigned, 2) > 0 THEN
      INSERT INTO public.marketplace_escrow_ledger
        (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
      VALUES
        (p_order_id, 'PAYOUT', round(v_margin - v_assigned, 2), NULL, NULL, 'RELEASED',
         'MKT-PAY-UNALLOC-' || p_order_id, 'Margin not yet assigned to a category', 'unallocated');
    END IF;
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'completed', balance_paid = p_amount_paid, balance_paid_at = now(),
      balance_reference = p_payment_reference, escrow_released = total, updated_at = now()
  WHERE id = p_order_id;

  PERFORM public.marketplace__event(p_order_id, 'balance_paid',
    'Balance received. Your goods are ready for collection at the NDC.', p_amount_paid);

  RETURN jsonb_build_object('success', true, 'status', 'completed', 'supplier_paid', v_order.supplier_total,
                            'delivery_fee', COALESCE(v_order.delivery_fee, 0), 'margin', v_margin);
END;
$function$;

-- ── 5. Execute privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.marketplace_ndc_inspect(uuid, boolean, text, numeric)   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_confirm_balance(uuid, text, numeric)        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__apply_overdue(uuid)                        FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.marketplace_ndc_inspect(uuid, boolean, text, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_confirm_balance(uuid, text, numeric)      TO service_role;
