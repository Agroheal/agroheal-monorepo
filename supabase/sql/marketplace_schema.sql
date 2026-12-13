-- ==============================================================================
-- Migration: Green Card Marketplace — schema, RLS & atomic escrow RPCs
-- ------------------------------------------------------------------------------
-- Producer–Consumer superstructure (stalls, products, bulk orders, NDC, escrow).
-- Supabase-native: all money movement is done in SECURITY DEFINER RPCs that write
-- double-entry rows. New tables are namespaced with `marketplace_` / `ndc_` to
-- avoid colliding with existing prod tables (`orders`, `products`, `transactions`).
--
-- See docs/MARKETPLACE.md for the design. Apply to DEV first, then PROD.
-- ==============================================================================

-- ── 1. Tables ─────────────────────────────────────────────────────────────────

-- Producer stalls (individual farmers, LGA group farms, processors)
CREATE TABLE IF NOT EXISTS public.marketplace_stalls (
  id                  uuid DEFAULT gen_random_uuid() NOT NULL,
  owner_id            uuid NOT NULL,
  stall_type          text NOT NULL DEFAULT 'individual_farmer'
                        CHECK (stall_type IN ('individual_farmer','group_farm','processor')),
  farm_id             uuid,
  display_name        text NOT NULL,
  slug                text NOT NULL,
  tier                text NOT NULL DEFAULT 'verified'
                        CHECK (tier IN ('organic','verified')),
  bio                 text,
  state               text,
  lga                 text,
  address             text,
  verification_status text NOT NULL DEFAULT 'pending'
                        CHECK (verification_status IN ('pending','verified','rejected')),
  organic_cert_ref    text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_stalls_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_stalls_slug_key UNIQUE (slug),
  CONSTRAINT marketplace_stalls_owner_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT marketplace_stalls_farm_fkey  FOREIGN KEY (farm_id)  REFERENCES public.farm_groups(id) ON DELETE SET NULL
);

-- Transparency uploads (production/processing standards, sources, ingredients)
CREATE TABLE IF NOT EXISTS public.marketplace_stall_standards (
  id          uuid DEFAULT gen_random_uuid() NOT NULL,
  stall_id    uuid NOT NULL,
  doc_type    text NOT NULL DEFAULT 'standard',
  file_url    text NOT NULL,
  notes       text,
  uploaded_by uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_stall_standards_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_stall_standards_stall_fkey FOREIGN KEY (stall_id) REFERENCES public.marketplace_stalls(id) ON DELETE CASCADE
);

-- Product listings
CREATE TABLE IF NOT EXISTS public.marketplace_products (
  id                 uuid DEFAULT gen_random_uuid() NOT NULL,
  stall_id           uuid NOT NULL,
  name               text NOT NULL,
  slug               text NOT NULL,
  description        text,
  category           text,
  tier               text NOT NULL DEFAULT 'verified'
                       CHECK (tier IN ('organic','verified')),
  unit               text NOT NULL DEFAULT 'kg',
  price_per_unit     numeric NOT NULL DEFAULT 0,
  available_quantity numeric NOT NULL DEFAULT 0,
  harvest_schedule   text,
  images             jsonb NOT NULL DEFAULT '[]'::jsonb,
  status             text NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft','active','out_of_stock','archived')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_products_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_products_stall_slug_key UNIQUE (stall_id, slug),
  CONSTRAINT marketplace_products_stall_fkey FOREIGN KEY (stall_id) REFERENCES public.marketplace_stalls(id) ON DELETE CASCADE
);

-- Neighbourhood Distribution Centres
CREATE TABLE IF NOT EXISTS public.ndc_centres (
  id          uuid DEFAULT gen_random_uuid() NOT NULL,
  name        text NOT NULL,
  slug        text NOT NULL,
  operator_id uuid,
  state       text,
  lga         text,
  address     text,
  capacity    integer,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ndc_centres_pkey PRIMARY KEY (id),
  CONSTRAINT ndc_centres_slug_key UNIQUE (slug),
  CONSTRAINT ndc_centres_operator_fkey FOREIGN KEY (operator_id) REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Bulk orders
CREATE TABLE IF NOT EXISTS public.marketplace_orders (
  id               uuid DEFAULT gen_random_uuid() NOT NULL,
  buyer_id         uuid NOT NULL,
  stall_id         uuid NOT NULL,
  ndc_id           uuid,
  order_number     text NOT NULL,
  status           text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','paid','confirmed','dispatched','delivered','completed','cancelled','disputed')),
  subtotal         numeric NOT NULL DEFAULT 0,
  delivery_fee     numeric NOT NULL DEFAULT 0,
  total            numeric NOT NULL DEFAULT 0,
  escrow_upfront   numeric NOT NULL DEFAULT 0,
  escrow_released  numeric NOT NULL DEFAULT 0,
  project_category text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_orders_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_orders_number_key UNIQUE (order_number),
  CONSTRAINT marketplace_orders_buyer_fkey FOREIGN KEY (buyer_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT marketplace_orders_stall_fkey FOREIGN KEY (stall_id) REFERENCES public.marketplace_stalls(id) ON DELETE RESTRICT,
  CONSTRAINT marketplace_orders_ndc_fkey   FOREIGN KEY (ndc_id)   REFERENCES public.ndc_centres(id) ON DELETE SET NULL
);

-- Order line items
CREATE TABLE IF NOT EXISTS public.marketplace_order_items (
  id         uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id   uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity   numeric NOT NULL DEFAULT 1,
  unit_price numeric NOT NULL DEFAULT 0,
  line_total numeric NOT NULL DEFAULT 0,
  CONSTRAINT marketplace_order_items_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_order_items_order_fkey   FOREIGN KEY (order_id)   REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  CONSTRAINT marketplace_order_items_product_fkey FOREIGN KEY (product_id) REFERENCES public.marketplace_products(id) ON DELETE RESTRICT
);

-- Double-entry escrow movement log (mirrors wallet_ledger conventions)
CREATE TABLE IF NOT EXISTS public.marketplace_escrow_ledger (
  id           uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id     uuid NOT NULL,
  entry_type   text NOT NULL CHECK (entry_type IN ('HOLD','RELEASE','REFUND')),
  amount       numeric NOT NULL,
  balance_after numeric,
  recipient_id uuid,
  status       text NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD','RELEASED','REFUNDED')),
  reference_id text,
  description  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_escrow_ledger_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_escrow_ledger_order_fkey FOREIGN KEY (order_id) REFERENCES public.marketplace_orders(id) ON DELETE CASCADE
);

-- Delivery coordination + NDC verification
CREATE TABLE IF NOT EXISTS public.marketplace_deliveries (
  id                 uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id           uuid NOT NULL,
  ndc_id             uuid,
  courier            text,
  status             text NOT NULL DEFAULT 'pending',
  dispatched_at      timestamptz,
  delivered_at       timestamptz,
  verified_by        uuid,
  verified_at        timestamptz,
  verification_notes text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_deliveries_pkey PRIMARY KEY (id),
  CONSTRAINT marketplace_deliveries_order_fkey FOREIGN KEY (order_id) REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  CONSTRAINT marketplace_deliveries_ndc_fkey   FOREIGN KEY (ndc_id)   REFERENCES public.ndc_centres(id) ON DELETE SET NULL
);

-- ── 2. Indexes ────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_mkt_stalls_owner     ON public.marketplace_stalls(owner_id);
CREATE INDEX IF NOT EXISTS idx_mkt_stalls_slug      ON public.marketplace_stalls(slug);
CREATE INDEX IF NOT EXISTS idx_mkt_stalls_status    ON public.marketplace_stalls(verification_status);
CREATE INDEX IF NOT EXISTS idx_mkt_products_stall   ON public.marketplace_products(stall_id);
CREATE INDEX IF NOT EXISTS idx_mkt_products_status  ON public.marketplace_products(status);
CREATE INDEX IF NOT EXISTS idx_mkt_products_tier    ON public.marketplace_products(tier);
CREATE INDEX IF NOT EXISTS idx_ndc_centres_operator ON public.ndc_centres(operator_id);
CREATE INDEX IF NOT EXISTS idx_mkt_orders_buyer     ON public.marketplace_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_mkt_orders_stall     ON public.marketplace_orders(stall_id);
CREATE INDEX IF NOT EXISTS idx_mkt_orders_status    ON public.marketplace_orders(status);
CREATE INDEX IF NOT EXISTS idx_mkt_order_items_ord  ON public.marketplace_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_mkt_escrow_order     ON public.marketplace_escrow_ledger(order_id);
CREATE INDEX IF NOT EXISTS idx_mkt_deliveries_ord   ON public.marketplace_deliveries(order_id);

-- ── 3. Row Level Security ─────────────────────────────────────────────────────

ALTER TABLE public.marketplace_stalls          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_stall_standards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_products        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ndc_centres                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_orders          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_escrow_ledger   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_deliveries      ENABLE ROW LEVEL SECURITY;

-- Stalls: verified stalls are public; owners & admins manage
DROP POLICY IF EXISTS "Public can view verified stalls" ON public.marketplace_stalls;
CREATE POLICY "Public can view verified stalls" ON public.marketplace_stalls
  FOR SELECT TO public USING (verification_status = 'verified');

DROP POLICY IF EXISTS "Owners can view own stall" ON public.marketplace_stalls;
CREATE POLICY "Owners can view own stall" ON public.marketplace_stalls
  FOR SELECT TO authenticated USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners can manage own stall" ON public.marketplace_stalls;
CREATE POLICY "Owners can manage own stall" ON public.marketplace_stalls
  FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage all stalls" ON public.marketplace_stalls;
CREATE POLICY "Admins manage all stalls" ON public.marketplace_stalls
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- Standards: public read for verified stalls; owner manage; admin all
DROP POLICY IF EXISTS "Public can view stall standards" ON public.marketplace_stall_standards;
CREATE POLICY "Public can view stall standards" ON public.marketplace_stall_standards
  FOR SELECT TO public USING (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_stall_standards.stall_id AND s.verification_status = 'verified'
  ));

DROP POLICY IF EXISTS "Owners manage own standards" ON public.marketplace_stall_standards;
CREATE POLICY "Owners manage own standards" ON public.marketplace_stall_standards
  FOR ALL TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_stall_standards.stall_id AND s.owner_id = auth.uid()
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_stall_standards.stall_id AND s.owner_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Admins manage all standards" ON public.marketplace_stall_standards;
CREATE POLICY "Admins manage all standards" ON public.marketplace_stall_standards
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- Products: active listings public; stall owner manage; admin all
DROP POLICY IF EXISTS "Public can view active products" ON public.marketplace_products;
CREATE POLICY "Public can view active products" ON public.marketplace_products
  FOR SELECT TO public USING (status = 'active');

DROP POLICY IF EXISTS "Owners manage own products" ON public.marketplace_products;
CREATE POLICY "Owners manage own products" ON public.marketplace_products
  FOR ALL TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_products.stall_id AND s.owner_id = auth.uid()
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_products.stall_id AND s.owner_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Admins manage all products" ON public.marketplace_products;
CREATE POLICY "Admins manage all products" ON public.marketplace_products
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- NDC centres: active centres public; operator manage own; admin all
DROP POLICY IF EXISTS "Public can view active ndc centres" ON public.ndc_centres;
CREATE POLICY "Public can view active ndc centres" ON public.ndc_centres
  FOR SELECT TO public USING (status = 'active');

DROP POLICY IF EXISTS "Operators manage own ndc centre" ON public.ndc_centres;
CREATE POLICY "Operators manage own ndc centre" ON public.ndc_centres
  FOR ALL TO authenticated USING (operator_id = auth.uid()) WITH CHECK (operator_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage all ndc centres" ON public.ndc_centres;
CREATE POLICY "Admins manage all ndc centres" ON public.ndc_centres
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- Orders: buyer, producer (stall owner), NDC operator, admin
DROP POLICY IF EXISTS "Buyers view own orders" ON public.marketplace_orders;
CREATE POLICY "Buyers view own orders" ON public.marketplace_orders
  FOR SELECT TO authenticated USING (buyer_id = auth.uid());

DROP POLICY IF EXISTS "Producers view their stall orders" ON public.marketplace_orders;
CREATE POLICY "Producers view their stall orders" ON public.marketplace_orders
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_stalls s
    WHERE s.id = marketplace_orders.stall_id AND s.owner_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Ndc operators view their orders" ON public.marketplace_orders;
CREATE POLICY "Ndc operators view their orders" ON public.marketplace_orders
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.ndc_centres c
    WHERE c.id = marketplace_orders.ndc_id AND c.operator_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Admins manage all orders" ON public.marketplace_orders;
CREATE POLICY "Admins manage all orders" ON public.marketplace_orders
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- Order items: follow parent order visibility (buyer, producer, admin)
DROP POLICY IF EXISTS "Order items follow order visibility" ON public.marketplace_order_items;
CREATE POLICY "Order items follow order visibility" ON public.marketplace_order_items
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_orders o
    LEFT JOIN public.marketplace_stalls s ON s.id = o.stall_id
    WHERE o.id = marketplace_order_items.order_id
      AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR is_admin(auth.uid()))
  ));

-- Escrow ledger: buyer, recipient, admin
DROP POLICY IF EXISTS "Escrow visible to order parties" ON public.marketplace_escrow_ledger;
CREATE POLICY "Escrow visible to order parties" ON public.marketplace_escrow_ledger
  FOR SELECT TO authenticated USING (
    recipient_id = auth.uid()
    OR is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.marketplace_orders o
      WHERE o.id = marketplace_escrow_ledger.order_id AND o.buyer_id = auth.uid()
    )
  );

-- Deliveries: order parties + admin
DROP POLICY IF EXISTS "Deliveries visible to order parties" ON public.marketplace_deliveries;
CREATE POLICY "Deliveries visible to order parties" ON public.marketplace_deliveries
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_orders o
    LEFT JOIN public.marketplace_stalls s ON s.id = o.stall_id
    LEFT JOIN public.ndc_centres c ON c.id = o.ndc_id
    WHERE o.id = marketplace_deliveries.order_id
      AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR c.operator_id = auth.uid() OR is_admin(auth.uid()))
  ));

-- Orders + deliveries are written through RPCs (SECURITY DEFINER) and admins only,
-- so no direct INSERT policies are granted to buyers/operators.

-- ── 4. Atomic RPCs ────────────────────────────────────────────────────────────

-- Create a bulk order + line items atomically, computing totals server-side.
CREATE OR REPLACE FUNCTION public.marketplace_create_order(
  p_buyer_id      uuid,
  p_stall_id      uuid,
  p_items         jsonb,        -- [{"product_id": uuid, "quantity": number}, ...]
  p_ndc_id        uuid DEFAULT NULL,
  p_delivery_fee  numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_item      jsonb;
  v_product   public.marketplace_products%ROWTYPE;
  v_subtotal  numeric := 0;
  v_qty       numeric;
  v_order_id  uuid;
  v_number    text;
  v_upfront   numeric;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'No order items supplied.');
  END IF;

  v_number := 'MKT-ORD-' || floor(extract(epoch from now()))::bigint || '-' || substr(md5(random()::text), 1, 6);

  INSERT INTO public.marketplace_orders (buyer_id, stall_id, ndc_id, order_number, status, delivery_fee)
  VALUES (p_buyer_id, p_stall_id, p_ndc_id, v_number, 'pending', COALESCE(p_delivery_fee, 0))
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric, 0);

    SELECT * INTO v_product FROM public.marketplace_products WHERE id = (v_item->>'product_id')::uuid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_item->>'product_id';
    END IF;
    IF v_product.stall_id <> p_stall_id THEN
      RAISE EXCEPTION 'Product % does not belong to this stall', v_product.id;
    END IF;
    IF v_product.available_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_product.name;
    END IF;

    INSERT INTO public.marketplace_order_items (order_id, product_id, quantity, unit_price, line_total)
    VALUES (v_order_id, v_product.id, v_qty, v_product.price_per_unit, v_qty * v_product.price_per_unit);

    v_subtotal := v_subtotal + (v_qty * v_product.price_per_unit);
  END LOOP;

  v_upfront := round((v_subtotal + COALESCE(p_delivery_fee, 0)) * 0.10, 2);

  UPDATE public.marketplace_orders
  SET subtotal = v_subtotal,
      total = v_subtotal + COALESCE(p_delivery_fee, 0),
      escrow_upfront = v_upfront
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_number,
    'subtotal', v_subtotal,
    'total', v_subtotal + COALESCE(p_delivery_fee, 0),
    'escrow_upfront', v_upfront
  );
END;
$function$;

-- Confirm the 10% upfront payment for an order (idempotent).
CREATE OR REPLACE FUNCTION public.marketplace_confirm_upfront(
  p_order_id uuid,
  p_flw_ref  text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  -- Idempotency: already past pending
  IF v_order.status <> 'pending' THEN
    RETURN jsonb_build_object('success', true, 'message', 'Order already confirmed.', 'status', v_order.status);
  END IF;

  UPDATE public.marketplace_orders SET status = 'paid', updated_at = now() WHERE id = p_order_id;

  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
  VALUES
    (p_order_id, 'HOLD', v_order.escrow_upfront, v_order.escrow_upfront, NULL, 'HELD',
     'MKT-ESC-HOLD-' || p_order_id, 'Upfront escrow held for order ' || v_order.order_number || ' (' || p_flw_ref || ')');

  RETURN jsonb_build_object('success', true, 'status', 'paid', 'held', v_order.escrow_upfront);
END;
$function$;

-- Release the 90% balance to the producer after NDC verification (idempotent).
-- Callable by the order's NDC operator or an admin.
CREATE OR REPLACE FUNCTION public.marketplace_release_escrow(
  p_order_id uuid,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order     public.marketplace_orders%ROWTYPE;
  v_owner_id  uuid;
  v_balance   numeric;
  v_new_bal   numeric;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  -- Authorization: admin, or the NDC operator of this order's centre
  IF NOT (is_admin(p_actor_id) OR EXISTS (
    SELECT 1 FROM public.ndc_centres c
    WHERE c.id = v_order.ndc_id AND c.operator_id = p_actor_id
  )) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to release escrow.');
  END IF;

  -- Idempotency: already released / completed
  IF v_order.status IN ('completed','cancelled') THEN
    RETURN jsonb_build_object('success', true, 'message', 'Escrow already settled.', 'status', v_order.status);
  END IF;

  SELECT owner_id INTO v_owner_id FROM public.marketplace_stalls WHERE id = v_order.stall_id;
  v_balance := round(v_order.total - v_order.escrow_upfront, 2);

  -- Credit producer wallet (double-entry) — deterministic reference for idempotency
  SELECT COALESCE(wallet_balance, 0) INTO v_new_bal FROM public.profiles WHERE id = v_owner_id;
  v_new_bal := COALESCE(v_new_bal, 0) + v_balance;

  UPDATE public.profiles SET wallet_balance = v_new_bal WHERE id = v_owner_id;

  INSERT INTO public.wallet_ledger
    (user_id, amount, balance_after, entry_type, category, status, reference_id, description)
  VALUES
    (v_owner_id, v_balance, v_new_bal, 'CREDIT', 'MARKETPLACE_SALE', 'AVAILABLE',
     'MKT-ESC-REL-' || p_order_id, 'Marketplace order ' || v_order.order_number || ' escrow released');

  UPDATE public.marketplace_orders
  SET status = 'completed', escrow_released = v_balance, updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
  VALUES
    (p_order_id, 'RELEASE', v_balance, v_balance, v_owner_id, 'RELEASED',
     'MKT-ESC-REL-' || p_order_id, 'Balance released to producer for order ' || v_order.order_number);

  RETURN jsonb_build_object('success', true, 'status', 'completed', 'released', v_balance);
END;
$function$;

-- Refund held escrow back to the buyer (dispute/cancel, admin only, idempotent).
CREATE OR REPLACE FUNCTION public.marketplace_refund_escrow(
  p_order_id uuid,
  p_actor_id uuid,
  p_reason   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order   public.marketplace_orders%ROWTYPE;
  v_new_bal numeric;
BEGIN
  IF NOT is_admin(p_actor_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to refund escrow.');
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  IF v_order.status IN ('completed','cancelled') THEN
    RETURN jsonb_build_object('success', true, 'message', 'Order already settled.', 'status', v_order.status);
  END IF;

  SELECT COALESCE(wallet_balance, 0) INTO v_new_bal FROM public.profiles WHERE id = v_order.buyer_id;
  v_new_bal := COALESCE(v_new_bal, 0) + v_order.escrow_upfront;

  UPDATE public.profiles SET wallet_balance = v_new_bal WHERE id = v_order.buyer_id;

  INSERT INTO public.wallet_ledger
    (user_id, amount, balance_after, entry_type, category, status, reference_id, description)
  VALUES
    (v_order.buyer_id, v_order.escrow_upfront, v_new_bal, 'CREDIT', 'MARKETPLACE_REFUND', 'AVAILABLE',
     'MKT-ESC-REF-' || p_order_id, 'Marketplace order ' || v_order.order_number || ' escrow refunded');

  UPDATE public.marketplace_orders SET status = 'cancelled', updated_at = now() WHERE id = p_order_id;

  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
  VALUES
    (p_order_id, 'REFUND', v_order.escrow_upfront, v_order.escrow_upfront, v_order.buyer_id, 'REFUNDED',
     'MKT-ESC-REF-' || p_order_id, COALESCE(p_reason, 'Escrow refunded to buyer'));

  RETURN jsonb_build_object('success', true, 'status', 'cancelled', 'refunded', v_order.escrow_upfront);
END;
$function$;

-- Admin sets a stall's verification status + tier (Organic/Verified).
CREATE OR REPLACE FUNCTION public.marketplace_set_stall_verification(
  p_stall_id        uuid,
  p_actor_id        uuid,
  p_status          text,
  p_organic_cert_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_admin(p_actor_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to verify stalls.');
  END IF;

  IF p_status NOT IN ('pending','verified','rejected') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid verification status.');
  END IF;

  UPDATE public.marketplace_stalls
  SET verification_status = p_status,
      organic_cert_ref = p_organic_cert_ref,
      tier = CASE WHEN p_status = 'verified' AND p_organic_cert_ref IS NOT NULL THEN 'organic' ELSE tier END,
      updated_at = now()
  WHERE id = p_stall_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Stall not found.');
  END IF;

  RETURN jsonb_build_object('success', true, 'status', p_status);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.marketplace_create_order(uuid, uuid, jsonb, uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_confirm_upfront(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_release_escrow(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_refund_escrow(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_set_stall_verification(uuid, uuid, text, text) TO authenticated, service_role;
