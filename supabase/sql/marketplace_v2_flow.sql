-- ==============================================================================
-- Migration: Green Card Marketplace v2 — the agreed order flow
-- ------------------------------------------------------------------------------
-- Run AFTER marketplace_schema.sql. Safe to re-run (idempotent). Additive only:
-- no table or column is dropped; the old single-stall order RPCs are dropped and
-- replaced by the functions below.
--
-- Agreed flow (management decisions, Dec 2026):
--   1. Buyer can buy from MANY vendors in one checkout and pays ONE 10% deposit.
--      The checkout is split into one order per vendor ("checkout group").
--   2. Vendor delivers to the chosen NDC. The NDC checks quantity + quality.
--        - Accepted  -> buyer has 48 hours to pay the remaining balance online.
--        - Rejected  -> vendor may offer a replacement; buyer accepts/declines.
--                       If the vendor refuses or the buyer declines, the order is
--                       cancelled and the deposit goes to the COMPANY (no refund).
--   3. Balance paid -> supplier's AgroHeal wallet is credited with the agreed
--      supplier price; the margin (marketplace price - supplier price) is split
--      by admin-entered percentages: NDC (to the operator's wallet), Company,
--      5x7 Matrix, Ecosystem. Any unassigned % is recorded as "unallocated".
--      No buyer confirmation step.
--   4. Balance not paid within 48h -> 10% of the deposit is forfeited to the
--      COMPANY per day. After 10 days the whole deposit is gone and the order is
--      cancelled. The buyer must still pay the full item price to complete, so
--      the amount due = total - deposit + forfeited.
--   5. Prices: the supplier PROPOSES a price; admin approves the supplier price
--      and the marketplace price before the product can be sold.
-- ==============================================================================

-- ── 1. Columns ────────────────────────────────────────────────────────────────

-- Products: price approval. price_per_unit stays the BUYER (marketplace) price.
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS proposed_price numeric;
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS supplier_price numeric;
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS price_status   text NOT NULL DEFAULT 'pending';
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS price_note     text;
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS price_reviewed_at timestamptz;

-- Products: per-state prices the producer sets. Each entry is { "state": "Lagos", "price": 1300 }.
ALTER TABLE public.marketplace_products ADD COLUMN IF NOT EXISTS state_prices jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Order items: snapshot of what the supplier gets per unit.
ALTER TABLE public.marketplace_order_items ADD COLUMN IF NOT EXISTS supplier_unit_price numeric NOT NULL DEFAULT 0;
ALTER TABLE public.marketplace_order_items ADD COLUMN IF NOT EXISTS supplier_line_total numeric NOT NULL DEFAULT 0;

-- Order items: the state the buyer bought from (each state has its own price).
ALTER TABLE public.marketplace_order_items ADD COLUMN IF NOT EXISTS state text;

-- Orders: group link, supplier/margin snapshot, NDC inspection, balance, forfeits.
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS group_id           uuid;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS supplier_total     numeric NOT NULL DEFAULT 0;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS ndc_inspected_at   timestamptz;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS ndc_inspected_by   uuid;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS rejection_reason   text;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS replacement_status text;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS balance_due_at     timestamptz;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS balance_paid_at    timestamptz;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS balance_paid       numeric NOT NULL DEFAULT 0;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS balance_reference  text;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS forfeited_amount   numeric NOT NULL DEFAULT 0;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS cancel_reason      text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mkt_orders_balance_reference
  ON public.marketplace_orders(balance_reference) WHERE balance_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mkt_orders_group ON public.marketplace_orders(group_id);
CREATE INDEX IF NOT EXISTS idx_mkt_orders_balance_due
  ON public.marketplace_orders(balance_due_at) WHERE status = 'delivered';

-- Escrow ledger: which bucket a movement belongs to + new movement kinds.
ALTER TABLE public.marketplace_escrow_ledger ADD COLUMN IF NOT EXISTS bucket text;

DO $$
BEGIN
  ALTER TABLE public.marketplace_escrow_ledger DROP CONSTRAINT IF EXISTS marketplace_escrow_ledger_entry_type_check;
  ALTER TABLE public.marketplace_escrow_ledger ADD CONSTRAINT marketplace_escrow_ledger_entry_type_check
    CHECK (entry_type IN ('HOLD','RELEASE','REFUND','PAYOUT','FORFEIT'));
  ALTER TABLE public.marketplace_escrow_ledger DROP CONSTRAINT IF EXISTS marketplace_escrow_ledger_status_check;
  ALTER TABLE public.marketplace_escrow_ledger ADD CONSTRAINT marketplace_escrow_ledger_status_check
    CHECK (status IN ('HELD','RELEASED','REFUNDED','FORFEITED'));

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_products_price_status_chk') THEN
    ALTER TABLE public.marketplace_products ADD CONSTRAINT marketplace_products_price_status_chk
      CHECK (price_status IN ('pending','approved','rejected')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_products_prices_nonneg') THEN
    ALTER TABLE public.marketplace_products ADD CONSTRAINT marketplace_products_prices_nonneg
      CHECK (COALESCE(proposed_price, 0) >= 0 AND COALESCE(supplier_price, 0) >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_orders_replacement_chk') THEN
    ALTER TABLE public.marketplace_orders ADD CONSTRAINT marketplace_orders_replacement_chk
      CHECK (replacement_status IS NULL OR replacement_status IN
             ('awaiting_vendor','offered','accepted','declined','refused')) NOT VALID;
  END IF;
END $$;

-- ── 2. New tables ─────────────────────────────────────────────────────────────

-- One checkout = one 10% payment, covering one order per vendor.
CREATE TABLE IF NOT EXISTS public.marketplace_checkout_groups (
  id                uuid DEFAULT gen_random_uuid() NOT NULL,
  buyer_id          uuid NOT NULL,
  ndc_id            uuid NOT NULL,
  group_number      text NOT NULL,
  total             numeric NOT NULL DEFAULT 0,
  upfront_total     numeric NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
  payment_reference text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_checkout_groups_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_checkout_groups_number_key UNIQUE (group_number),
  CONSTRAINT marketplace_checkout_groups_buyer_fkey FOREIGN KEY (buyer_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT marketplace_checkout_groups_ndc_fkey FOREIGN KEY (ndc_id) REFERENCES public.ndc_centres(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mkt_groups_payment_reference
  ON public.marketplace_checkout_groups(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mkt_groups_buyer ON public.marketplace_checkout_groups(buyer_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_orders_group_fkey') THEN
    ALTER TABLE public.marketplace_orders ADD CONSTRAINT marketplace_orders_group_fkey
      FOREIGN KEY (group_id) REFERENCES public.marketplace_checkout_groups(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Admin-entered margin split (percent of the margin, per bucket).
CREATE TABLE IF NOT EXISTS public.marketplace_margin_config (
  bucket     text NOT NULL,
  percent    numeric NOT NULL DEFAULT 0 CHECK (percent >= 0 AND percent <= 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT marketplace_margin_config_pkey PRIMARY KEY (bucket),
  CONSTRAINT marketplace_margin_config_bucket_chk CHECK (bucket IN ('ndc','company','matrix','ecosystem'))
);
-- Starting figures from the decisions so far (NDC 30%, company 25%). Matrix and
-- ecosystem start at 0 for the admin to enter; the unassigned 45% is recorded
-- as "unallocated" until then. Existing values are never overwritten.
INSERT INTO public.marketplace_margin_config (bucket, percent) VALUES
  ('ndc', 30), ('company', 25), ('matrix', 0), ('ecosystem', 0)
ON CONFLICT (bucket) DO NOTHING;

-- Order timeline, shown to the buyer (deposit deductions are announced here).
CREATE TABLE IF NOT EXISTS public.marketplace_order_events (
  id         uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id   uuid NOT NULL,
  event_type text NOT NULL,
  message    text NOT NULL,
  amount     numeric,
  actor_id   uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_order_events_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_order_events_order_fkey FOREIGN KEY (order_id) REFERENCES public.marketplace_orders(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mkt_events_order ON public.marketplace_order_events(order_id, created_at);

-- ── 3. RLS for new tables + updated product visibility ────────────────────────

ALTER TABLE public.marketplace_checkout_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_margin_config   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_events    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Buyers view own checkout groups" ON public.marketplace_checkout_groups;
CREATE POLICY "Buyers view own checkout groups" ON public.marketplace_checkout_groups
  FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins view margin config" ON public.marketplace_margin_config;
CREATE POLICY "Admins view margin config" ON public.marketplace_margin_config
  FOR SELECT TO authenticated USING (is_admin(auth.uid()));

DROP POLICY IF EXISTS "Order events visible to order parties" ON public.marketplace_order_events;
CREATE POLICY "Order events visible to order parties" ON public.marketplace_order_events
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_orders o
    LEFT JOIN public.marketplace_stalls s ON s.id = o.stall_id
    LEFT JOIN public.ndc_centres c ON c.id = o.ndc_id
    WHERE o.id = marketplace_order_events.order_id
      AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR c.operator_id = auth.uid() OR is_admin(auth.uid()))
  ));

-- A product is on sale only once an admin has approved its prices.
DROP POLICY IF EXISTS "Public can view active products" ON public.marketplace_products;
CREATE POLICY "Public can view active products" ON public.marketplace_products
  FOR SELECT TO public USING (
    status = 'active' AND supplier_price IS NOT NULL AND price_per_unit > 0 AND EXISTS (
      SELECT 1 FROM public.marketplace_stalls s
      WHERE s.id = marketplace_products.stall_id AND s.verification_status = 'verified'
    )
  );

-- ── 4. Price guard: suppliers can only PROPOSE a price ────────────────────────
-- SECURITY INVOKER on purpose (see marketplace_guard_stall_fields).
CREATE OR REPLACE FUNCTION public.marketplace_guard_product_price()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_admin(auth.uid()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.price_per_unit    := 0;
      NEW.supplier_price    := NULL;
      NEW.price_status      := 'pending';
      NEW.price_note        := NULL;
      NEW.price_reviewed_at := NULL;
    ELSE
      NEW.price_per_unit    := OLD.price_per_unit;
      NEW.supplier_price    := OLD.supplier_price;
      NEW.price_note        := OLD.price_note;
      NEW.price_reviewed_at := OLD.price_reviewed_at;
      NEW.stall_id          := OLD.stall_id;
      IF NEW.proposed_price IS DISTINCT FROM OLD.proposed_price
         OR NEW.state_prices IS DISTINCT FROM OLD.state_prices THEN
        NEW.price_status := 'pending';   -- new proposal goes back to admin
      ELSE
        NEW.price_status := OLD.price_status;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_marketplace_guard_product_price ON public.marketplace_products;
CREATE TRIGGER trg_marketplace_guard_product_price
  BEFORE INSERT OR UPDATE ON public.marketplace_products
  FOR EACH ROW EXECUTE FUNCTION public.marketplace_guard_product_price();

-- ── 5. Internal helpers (not callable by clients) ─────────────────────────────

-- Credit a member's wallet once per reference (AGENTS.md §4 idempotency).
CREATE OR REPLACE FUNCTION public.marketplace__credit_wallet(
  p_user_id uuid, p_amount numeric, p_category text, p_reference text, p_description text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_new_bal numeric;
BEGIN
  IF p_user_id IS NULL OR COALESCE(p_amount, 0) <= 0 THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.wallet_ledger
    WHERE user_id = p_user_id AND category = p_category AND reference_id = p_reference
  ) THEN
    RETURN;
  END IF;

  UPDATE public.profiles
  SET wallet_balance = COALESCE(wallet_balance, 0) + p_amount
  WHERE id = p_user_id
  RETURNING wallet_balance INTO v_new_bal;

  INSERT INTO public.wallet_ledger
    (user_id, amount, balance_after, entry_type, category, status, reference_id, description)
  VALUES
    (p_user_id, p_amount, v_new_bal, 'CREDIT', p_category, 'AVAILABLE', p_reference, p_description);
END;
$function$;

CREATE OR REPLACE FUNCTION public.marketplace__event(
  p_order_id uuid, p_type text, p_message text, p_amount numeric DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO public.marketplace_order_events (order_id, event_type, message, amount, actor_id)
  VALUES (p_order_id, p_type, p_message, p_amount, auth.uid());
$function$;

-- Return an order's reserved stock to its products.
CREATE OR REPLACE FUNCTION public.marketplace__restore_stock(p_order_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  UPDATE public.marketplace_products p
  SET available_quantity = p.available_quantity + i.quantity, updated_at = now()
  FROM public.marketplace_order_items i
  WHERE i.order_id = p_order_id AND i.product_id = p.id;
$function$;

-- Move whatever is left of an order's deposit to the company and cancel it.
CREATE OR REPLACE FUNCTION public.marketplace__forfeit_and_cancel(
  p_order_id uuid, p_reason text, p_restore_stock boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order  public.marketplace_orders%ROWTYPE;
  v_remain numeric;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status IN ('cancelled','completed') THEN
    RETURN;
  END IF;

  v_remain := round(v_order.escrow_upfront - v_order.forfeited_amount, 2);
  IF v_order.status <> 'pending' AND v_remain > 0 THEN
    INSERT INTO public.marketplace_escrow_ledger
      (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
    VALUES
      (p_order_id, 'FORFEIT', v_remain, 0, NULL, 'FORFEITED', 'MKT-FORFEIT-' || p_order_id || '-FINAL',
       'Deposit forfeited to company: ' || p_reason, 'company');
    UPDATE public.marketplace_orders SET forfeited_amount = escrow_upfront WHERE id = p_order_id;
  END IF;

  IF p_restore_stock THEN
    PERFORM public.marketplace__restore_stock(p_order_id);
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'cancelled', cancel_reason = p_reason, balance_due_at = NULL, updated_at = now()
  WHERE id = p_order_id;

  PERFORM public.marketplace__event(p_order_id, 'cancelled', 'Order cancelled: ' || p_reason, v_remain);
END;
$function$;

-- Apply the late-payment rule to one order: 10% of the deposit per started day
-- after the 48h deadline goes to the company; after 10 full days the order is
-- cancelled and the goods go back to the vendor (stock restored).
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

    v_due := round(v_order.total - v_order.escrow_upfront + v_target, 2);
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

-- ── 6. Client-facing RPCs ─────────────────────────────────────────────────────
-- Identity ALWAYS comes from auth.uid(), never from a parameter.

-- The single-stall flow is replaced; remove its entry points.
DROP FUNCTION IF EXISTS public.marketplace_create_order(uuid, jsonb, uuid);
DROP FUNCTION IF EXISTS public.marketplace_confirm_upfront(uuid, text, numeric);
DROP FUNCTION IF EXISTS public.marketplace_release_escrow(uuid);
DROP FUNCTION IF EXISTS public.marketplace_refund_escrow(uuid, text);

-- Create one checkout across any number of vendors. Items are grouped into one
-- order per stall. Prices come from the DB; stock is reserved here.
CREATE OR REPLACE FUNCTION public.marketplace_create_checkout(
  p_items  jsonb,   -- [{"product_id": uuid, "quantity": number, "state": text}, ...]
  p_ndc_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_buyer     uuid := auth.uid();
  v_group_id  uuid;
  v_group_no  text;
  v_item      jsonb;
  v_qty       numeric;
  v_state     text;
  v_state_price numeric;
  v_unit_price  numeric;
  v_item_ndc_id uuid;
  v_product   public.marketplace_products%ROWTYPE;
  v_stall     public.marketplace_stalls%ROWTYPE;
  v_order_id  uuid;
  v_orders    jsonb := '[]'::jsonb;
  v_rec       record;
  v_total     numeric := 0;
  v_upfront   numeric := 0;
  v_o_upfront numeric;
BEGIN
  IF v_buyer IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Your cart must contain between 1 and 50 items.');
  END IF;
  IF p_ndc_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.ndc_centres WHERE id = p_ndc_id AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Choose an active distribution centre (NDC) for pickup.');
  END IF;

  v_group_no := 'MKT-CHK-' || floor(extract(epoch FROM now()))::bigint || '-' || substr(md5(random()::text), 1, 6);
  INSERT INTO public.marketplace_checkout_groups (buyer_id, ndc_id, group_number, status)
  VALUES (v_buyer, p_ndc_id, v_group_no, 'pending')
  RETURNING id INTO v_group_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_qty := (v_item->>'quantity')::numeric;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Invalid quantity';
    END;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be greater than zero';
    END IF;
    v_state := NULLIF(trim(COALESCE(v_item->>'state', '')), '');

    -- Each state has its own pickup centre. The buyer picks one per state.
    v_item_ndc_id := NULL;
    BEGIN
      v_item_ndc_id := NULLIF(trim(COALESCE(v_item->>'ndc_id', '')), '')::uuid;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Invalid pickup centre';
    END;
    IF v_item_ndc_id IS NULL THEN
      v_item_ndc_id := p_ndc_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ndc_centres WHERE id = v_item_ndc_id AND status = 'active') THEN
      RAISE EXCEPTION 'Choose an active pickup centre';
    END IF;
    IF v_state IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.ndc_centres
      WHERE id = v_item_ndc_id AND lower(state) = lower(v_state)
    ) THEN
      RAISE EXCEPTION 'The pickup centre must be in %', v_state;
    END IF;

    SELECT * INTO v_product FROM public.marketplace_products
    WHERE id = (v_item->>'product_id')::uuid
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A product in your cart no longer exists';
    END IF;
    IF v_product.status <> 'active' OR v_product.supplier_price IS NULL OR v_product.price_per_unit <= 0 THEN
      RAISE EXCEPTION '% is not available', v_product.name;
    END IF;

    -- Price for the state the buyer chose (falls back to the base price).
    v_unit_price := v_product.price_per_unit;
    IF v_state IS NOT NULL THEN
      SELECT (e->>'price')::numeric INTO v_state_price
      FROM jsonb_array_elements(v_product.state_prices) e
      WHERE lower(e->>'state') = lower(v_state)
      LIMIT 1;
      v_unit_price := COALESCE(v_state_price, v_product.price_per_unit);
    END IF;
    IF v_unit_price IS NULL OR v_unit_price <= 0 THEN
      RAISE EXCEPTION '% is not available', v_product.name;
    END IF;

    IF v_product.available_quantity < v_qty THEN
      RAISE EXCEPTION 'Not enough stock for %', v_product.name;
    END IF;

    SELECT * INTO v_stall FROM public.marketplace_stalls WHERE id = v_product.stall_id;
    IF v_stall.verification_status <> 'verified' THEN
      RAISE EXCEPTION '% is not available', v_product.name;
    END IF;
    IF v_stall.owner_id = v_buyer THEN
      RAISE EXCEPTION 'You cannot buy from your own stall (%)', v_product.name;
    END IF;

    -- One order per vendor inside this checkout
    SELECT id INTO v_order_id FROM public.marketplace_orders
    WHERE group_id = v_group_id AND stall_id = v_stall.id;
    IF NOT FOUND THEN
      INSERT INTO public.marketplace_orders
        (buyer_id, stall_id, ndc_id, group_id, order_number, status, delivery_fee)
      VALUES
        (v_buyer, v_stall.id, v_item_ndc_id, v_group_id,
         'MKT-ORD-' || floor(extract(epoch FROM now()))::bigint || '-' || substr(md5(random()::text), 1, 6),
         'pending', 0)
      RETURNING id INTO v_order_id;
    END IF;

    UPDATE public.marketplace_products
    SET available_quantity = available_quantity - v_qty, updated_at = now()
    WHERE id = v_product.id;

    INSERT INTO public.marketplace_order_items
      (order_id, product_id, quantity, unit_price, line_total, supplier_unit_price, supplier_line_total, state)
    VALUES
      (v_order_id, v_product.id, v_qty, v_unit_price, round(v_qty * v_unit_price, 2),
       v_product.supplier_price, round(v_qty * v_product.supplier_price, 2), v_state);
  END LOOP;

  -- Totals per vendor order, then for the whole checkout
  FOR v_rec IN
    SELECT o.id, o.order_number, o.stall_id,
           SUM(i.line_total) AS subtotal, SUM(i.supplier_line_total) AS supplier_total
    FROM public.marketplace_orders o
    JOIN public.marketplace_order_items i ON i.order_id = o.id
    WHERE o.group_id = v_group_id
    GROUP BY o.id, o.order_number, o.stall_id
  LOOP
    v_o_upfront := round(v_rec.subtotal * 0.10, 2);
    UPDATE public.marketplace_orders
    SET subtotal = v_rec.subtotal, total = v_rec.subtotal,
        supplier_total = v_rec.supplier_total, escrow_upfront = v_o_upfront
    WHERE id = v_rec.id;

    v_total   := v_total + v_rec.subtotal;
    v_upfront := v_upfront + v_o_upfront;
    v_orders  := v_orders || jsonb_build_object(
      'order_id', v_rec.id, 'order_number', v_rec.order_number, 'stall_id', v_rec.stall_id,
      'total', v_rec.subtotal, 'escrow_upfront', v_o_upfront);
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Checkout total must be greater than zero';
  END IF;

  UPDATE public.marketplace_checkout_groups
  SET total = v_total, upfront_total = v_upfront
  WHERE id = v_group_id;

  RETURN jsonb_build_object(
    'success', true,
    'group_id', v_group_id,
    'group_number', v_group_no,
    'total', v_total,
    'upfront_total', v_upfront,
    'orders', v_orders
  );
END;
$function$;

-- SERVICE ROLE ONLY (marketplace-verify-payment Edge Function): the 10% deposit
-- for a whole checkout has been verified with Flutterwave.
CREATE OR REPLACE FUNCTION public.marketplace_confirm_deposit(
  p_group_id uuid, p_payment_reference text, p_amount_paid numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_group public.marketplace_checkout_groups%ROWTYPE;
  v_rec   record;
BEGIN
  IF p_payment_reference IS NULL OR length(trim(p_payment_reference)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Payment reference required.');
  END IF;

  SELECT * INTO v_group FROM public.marketplace_checkout_groups WHERE id = p_group_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Checkout not found.');
  END IF;

  IF v_group.payment_reference = p_payment_reference THEN
    RETURN jsonb_build_object('success', true, 'message', 'Deposit already confirmed.', 'status', v_group.status);
  END IF;
  IF EXISTS (SELECT 1 FROM public.marketplace_checkout_groups WHERE payment_reference = p_payment_reference)
     OR EXISTS (SELECT 1 FROM public.marketplace_orders
                WHERE payment_reference = p_payment_reference OR balance_reference = p_payment_reference) THEN
    RETURN jsonb_build_object('success', false, 'message', 'This payment has already been used.');
  END IF;

  IF v_group.status = 'cancelled' THEN
    -- Paid after the checkout expired: never keep money for nothing.
    PERFORM public.marketplace__credit_wallet(
      v_group.buyer_id, p_amount_paid, 'MARKETPLACE_REFUND', 'MKT-LATEPAY-' || p_payment_reference,
      'Marketplace deposit received after checkout ' || v_group.group_number || ' expired');
    RETURN jsonb_build_object('success', false, 'status', 'cancelled',
      'message', 'This checkout had expired. Your payment was credited to your wallet.');
  END IF;
  IF v_group.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Checkout is not awaiting payment.', 'status', v_group.status);
  END IF;
  IF COALESCE(p_amount_paid, 0) + 0.01 < v_group.upfront_total THEN
    RETURN jsonb_build_object('success', false, 'message', 'Paid amount is less than the required deposit.');
  END IF;

  UPDATE public.marketplace_checkout_groups
  SET status = 'paid', payment_reference = p_payment_reference, updated_at = now()
  WHERE id = p_group_id;

  FOR v_rec IN SELECT * FROM public.marketplace_orders WHERE group_id = p_group_id AND status = 'pending' LOOP
    UPDATE public.marketplace_orders SET status = 'paid', updated_at = now() WHERE id = v_rec.id;
    INSERT INTO public.marketplace_escrow_ledger
      (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
    VALUES
      (v_rec.id, 'HOLD', v_rec.escrow_upfront, v_rec.escrow_upfront, NULL, 'HELD',
       'MKT-ESC-HOLD-' || v_rec.id, '10% deposit held (' || p_payment_reference || ')', 'escrow');
    PERFORM public.marketplace__event(v_rec.id, 'deposit_paid',
      '10% deposit received. The vendor will now deliver to your chosen NDC.', v_rec.escrow_upfront);
  END LOOP;

  RETURN jsonb_build_object('success', true, 'status', 'paid', 'held', v_group.upfront_total);
END;
$function$;

-- NDC operator (or admin) inspects a delivery: accept -> 48h balance clock
-- starts; reject -> vendor decides on a replacement.
CREATE OR REPLACE FUNCTION public.marketplace_ndc_inspect(
  p_order_id uuid, p_accept boolean, p_note text DEFAULT NULL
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
    UPDATE public.marketplace_orders
    SET status = 'delivered', ndc_inspected_at = now(), ndc_inspected_by = v_actor,
        balance_due_at = now() + interval '48 hours', updated_at = now()
    WHERE id = p_order_id;
    PERFORM public.marketplace__event(p_order_id, 'ndc_accepted',
      'The NDC confirmed quantity and quality. Pay the balance of ₦'
        || to_char(v_order.total - v_order.escrow_upfront, 'FM999G999G990D00')
        || ' within 48 hours to collect your goods.'
        || COALESCE(' Note: ' || v_note, ''),
      round(v_order.total - v_order.escrow_upfront, 2));
    RETURN jsonb_build_object('success', true, 'status', 'delivered');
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

-- Vendor answers a rejection: offer a replacement, or refuse (order cancelled,
-- deposit to the company, rejected goods are NOT returned to stock).
CREATE OR REPLACE FUNCTION public.marketplace_vendor_replacement(p_order_id uuid, p_offer boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_order public.marketplace_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.marketplace_stalls WHERE id = v_order.stall_id AND owner_id = v_actor
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;
  IF v_order.status <> 'disputed' OR v_order.replacement_status IS DISTINCT FROM 'awaiting_vendor' THEN
    RETURN jsonb_build_object('success', false, 'message', 'This order is not waiting for your decision.');
  END IF;

  IF p_offer THEN
    UPDATE public.marketplace_orders SET replacement_status = 'offered', updated_at = now() WHERE id = p_order_id;
    PERFORM public.marketplace__event(p_order_id, 'replacement_offered',
      'The vendor offered to replace the rejected goods. Please accept or decline.');
    RETURN jsonb_build_object('success', true, 'replacement_status', 'offered');
  END IF;

  UPDATE public.marketplace_orders SET replacement_status = 'refused' WHERE id = p_order_id;
  PERFORM public.marketplace__forfeit_and_cancel(p_order_id, 'vendor did not replace rejected goods', false);
  RETURN jsonb_build_object('success', true, 'status', 'cancelled');
END;
$function$;

-- Buyer answers a replacement offer: accept -> back to awaiting delivery
-- (deposit stays on the order); decline -> cancelled, deposit to the company.
CREATE OR REPLACE FUNCTION public.marketplace_buyer_replacement(p_order_id uuid, p_accept boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.buyer_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;
  IF v_order.status <> 'disputed' OR v_order.replacement_status IS DISTINCT FROM 'offered' THEN
    RETURN jsonb_build_object('success', false, 'message', 'There is no replacement offer to answer.');
  END IF;

  IF p_accept THEN
    UPDATE public.marketplace_orders
    SET status = 'paid', replacement_status = 'accepted', ndc_inspected_at = NULL, ndc_inspected_by = NULL,
        updated_at = now()
    WHERE id = p_order_id;
    PERFORM public.marketplace__event(p_order_id, 'replacement_accepted',
      'You accepted the replacement. The vendor will deliver new goods to the NDC.');
    RETURN jsonb_build_object('success', true, 'status', 'paid');
  END IF;

  UPDATE public.marketplace_orders SET replacement_status = 'declined' WHERE id = p_order_id;
  PERFORM public.marketplace__forfeit_and_cancel(p_order_id, 'buyer declined the replacement', false);
  RETURN jsonb_build_object('success', true, 'status', 'cancelled');
END;
$function$;

-- SERVICE ROLE ONLY: the balance for one order has been verified with
-- Flutterwave. Applies any late deductions first, then pays everyone out.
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

  IF v_order.status <> 'delivered' THEN
    -- Money arrived for an order that can no longer be completed: refund it.
    PERFORM public.marketplace__credit_wallet(
      v_order.buyer_id, p_amount_paid, 'MARKETPLACE_REFUND', 'MKT-LATEPAY-' || p_payment_reference,
      'Marketplace balance received for order ' || v_order.order_number || ' that is ' || v_order.status);
    RETURN jsonb_build_object('success', false, 'status', v_order.status,
      'message', 'This order can no longer be paid. Your payment was credited to your wallet.');
  END IF;

  v_due := round(v_order.total - v_order.escrow_upfront + v_order.forfeited_amount, 2);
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

  -- 2. Margin split by the admin-entered percentages
  v_margin := round(v_order.total - v_order.supplier_total, 2);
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
                            'margin', v_margin);
END;
$function$;

-- Runs the time-based rules. Safe for anyone to call: it only applies the
-- fixed rules to the clock and takes no input. Also scheduled (see §8).
--   - unpaid checkouts older than 2 hours are cancelled and stock returned
--   - late balances lose 10% of the deposit per day; cancelled after 10 days
CREATE OR REPLACE FUNCTION public.marketplace_process_overdue()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_rec     record;
  v_expired int := 0;
  v_late    int := 0;
BEGIN
  FOR v_rec IN
    SELECT id FROM public.marketplace_checkout_groups
    WHERE status = 'pending' AND created_at < now() - interval '2 hours'
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.marketplace_checkout_groups SET status = 'cancelled', updated_at = now() WHERE id = v_rec.id;
    PERFORM public.marketplace__forfeit_and_cancel(o.id, 'deposit not paid within 2 hours', true)
    FROM public.marketplace_orders o WHERE o.group_id = v_rec.id AND o.status = 'pending';
    v_expired := v_expired + 1;
  END LOOP;

  FOR v_rec IN
    SELECT id FROM public.marketplace_orders
    WHERE status = 'delivered' AND balance_due_at < now()
  LOOP
    PERFORM public.marketplace__apply_overdue(v_rec.id);
    v_late := v_late + 1;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'expired_checkouts', v_expired, 'late_orders_checked', v_late);
END;
$function$;

-- Admin reviews a product's price. Approve sets the supplier price and the
-- marketplace (buyer) price; reject sends it back to the supplier.
CREATE OR REPLACE FUNCTION public.marketplace_review_price(
  p_product_id uuid, p_approve boolean, p_supplier_price numeric DEFAULT NULL,
  p_marketplace_price numeric DEFAULT NULL, p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to review prices.');
  END IF;

  IF p_approve THEN
    IF COALESCE(p_supplier_price, 0) <= 0 OR COALESCE(p_marketplace_price, 0) <= 0 THEN
      RETURN jsonb_build_object('success', false, 'message', 'Enter both the supplier price and the marketplace price.');
    END IF;
    IF p_marketplace_price < p_supplier_price THEN
      RETURN jsonb_build_object('success', false, 'message', 'The marketplace price cannot be lower than the supplier price.');
    END IF;
    UPDATE public.marketplace_products
    SET supplier_price = round(p_supplier_price, 2), price_per_unit = round(p_marketplace_price, 2),
        price_status = 'approved', price_note = NULLIF(trim(COALESCE(p_note, '')), ''),
        price_reviewed_at = now(), updated_at = now()
    WHERE id = p_product_id;
  ELSE
    UPDATE public.marketplace_products
    SET price_status = 'rejected', price_note = NULLIF(trim(COALESCE(p_note, '')), ''),
        price_reviewed_at = now(), updated_at = now()
    WHERE id = p_product_id;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Product not found.');
  END IF;
  RETURN jsonb_build_object('success', true, 'price_status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
END;
$function$;

-- Admin sets the margin split. p_config = {"ndc":30,"company":25,"matrix":0,"ecosystem":0}
CREATE OR REPLACE FUNCTION public.marketplace_set_margin_config(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key   text;
  v_pct   numeric;
  v_sum   numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized.');
  END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid figures.');
  END IF;

  FOR v_key IN SELECT jsonb_object_keys(p_config) LOOP
    IF v_key NOT IN ('ndc','company','matrix','ecosystem') THEN
      RETURN jsonb_build_object('success', false, 'message', 'Unknown category: ' || v_key);
    END IF;
    BEGIN
      v_pct := (p_config->>v_key)::numeric;
    EXCEPTION WHEN others THEN
      RETURN jsonb_build_object('success', false, 'message', 'Invalid percentage for ' || v_key);
    END;
    IF v_pct IS NULL OR v_pct < 0 OR v_pct > 100 THEN
      RETURN jsonb_build_object('success', false, 'message', 'Percentages must be between 0 and 100.');
    END IF;
  END LOOP;

  SELECT COALESCE(SUM(CASE WHEN p_config ? bucket THEN (p_config->>bucket)::numeric ELSE percent END), 0)
  INTO v_sum FROM public.marketplace_margin_config;
  IF v_sum > 100 THEN
    RETURN jsonb_build_object('success', false, 'message', 'The categories add up to more than 100%.');
  END IF;

  UPDATE public.marketplace_margin_config
  SET percent = (p_config->>bucket)::numeric, updated_at = now(), updated_by = auth.uid()
  WHERE p_config ? bucket;

  RETURN jsonb_build_object('success', true, 'total_percent', v_sum);
END;
$function$;

-- Admin override: cancel an order that is not completed. With p_refund the
-- buyer's remaining deposit goes back to their wallet; without it, it goes to
-- the company (the normal rule). Stock is returned in both cases.
CREATE OR REPLACE FUNCTION public.marketplace_admin_cancel(
  p_order_id uuid, p_reason text DEFAULT NULL, p_refund boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor  uuid := auth.uid();
  v_order  public.marketplace_orders%ROWTYPE;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'cancelled by admin');
  v_remain numeric;
BEGIN
  IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized.');
  END IF;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;
  IF v_order.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', true, 'message', 'Order already cancelled.', 'status', 'cancelled');
  END IF;
  IF v_order.status = 'completed' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Completed orders have been paid out and cannot be cancelled.');
  END IF;

  v_remain := round(v_order.escrow_upfront - v_order.forfeited_amount, 2);
  IF p_refund AND v_order.status <> 'pending' AND v_remain > 0 THEN
    PERFORM public.marketplace__credit_wallet(
      v_order.buyer_id, v_remain, 'MARKETPLACE_REFUND', 'MKT-ESC-REF-' || p_order_id,
      'Marketplace order ' || v_order.order_number || ' deposit refunded by admin');
    INSERT INTO public.marketplace_escrow_ledger
      (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description, bucket)
    VALUES
      (p_order_id, 'REFUND', v_remain, 0, v_order.buyer_id, 'REFUNDED', 'MKT-ESC-REF-' || p_order_id,
       v_reason || ' (refunded by admin ' || v_actor || ')', 'buyer');

    PERFORM public.marketplace__restore_stock(p_order_id);
    UPDATE public.marketplace_orders
    SET status = 'cancelled', cancel_reason = v_reason || ' (by admin, deposit refunded)',
        balance_due_at = NULL, updated_at = now()
    WHERE id = p_order_id;
    PERFORM public.marketplace__event(p_order_id, 'cancelled',
      'Order cancelled by admin. ₦' || to_char(v_remain, 'FM999G999G990D00') || ' refunded to your wallet.', v_remain);
    RETURN jsonb_build_object('success', true, 'status', 'cancelled', 'refunded', v_remain);
  END IF;

  PERFORM public.marketplace__forfeit_and_cancel(p_order_id, v_reason || ' (by admin)', true);
  RETURN jsonb_build_object('success', true, 'status', 'cancelled', 'refunded', 0);
END;
$function$;

-- ── 7. Execute privileges ─────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.marketplace_guard_product_price()                              FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__credit_wallet(uuid, numeric, text, text, text)    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__event(uuid, text, text, numeric)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__restore_stock(uuid)                               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__forfeit_and_cancel(uuid, text, boolean)           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace__apply_overdue(uuid)                               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_create_checkout(jsonb, uuid)                       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_confirm_deposit(uuid, text, numeric)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_ndc_inspect(uuid, boolean, text)                   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_vendor_replacement(uuid, boolean)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_buyer_replacement(uuid, boolean)                   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_confirm_balance(uuid, text, numeric)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_process_overdue()                                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_review_price(uuid, boolean, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_set_margin_config(jsonb)                           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_admin_cancel(uuid, text, boolean)                  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.marketplace_create_checkout(jsonb, uuid)                       TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_confirm_deposit(uuid, text, numeric)               TO service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_ndc_inspect(uuid, boolean, text)                   TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_vendor_replacement(uuid, boolean)                  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_buyer_replacement(uuid, boolean)                   TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_confirm_balance(uuid, text, numeric)               TO service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_process_overdue()                                  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_review_price(uuid, boolean, numeric, numeric, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_set_margin_config(jsonb)                           TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_admin_cancel(uuid, text, boolean)                  TO authenticated, service_role;

-- ── 8. Schedule the late-payment rule (only if pg_cron is enabled) ────────────
-- Without pg_cron the rule still applies: it runs whenever a buyer pays a
-- balance, and admins can run it from the admin app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'marketplace-process-overdue';
    PERFORM cron.schedule('marketplace-process-overdue', '*/15 * * * *',
                          'SELECT public.marketplace_process_overdue();');
  END IF;
END $$;
