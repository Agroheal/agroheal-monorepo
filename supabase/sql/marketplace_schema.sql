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


-- ── 2b. Hardening columns & constraints (idempotent) ─────────────────────────
-- The CHECKs are NOT VALID: enforced on every new/changed row, without failing
-- on rows that already exist. After cleaning old data, run
-- ALTER TABLE … VALIDATE CONSTRAINT … to also cover existing rows.

-- The gateway transaction that paid an order's upfront. UNIQUE so one
-- Flutterwave payment can never confirm more than one order.
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS payment_reference text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_mkt_orders_payment_reference
  ON public.marketplace_orders(payment_reference) WHERE payment_reference IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_products_price_nonneg') THEN
    ALTER TABLE public.marketplace_products
      ADD CONSTRAINT marketplace_products_price_nonneg CHECK (price_per_unit >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_products_qty_nonneg') THEN
    ALTER TABLE public.marketplace_products
      ADD CONSTRAINT marketplace_products_qty_nonneg CHECK (available_quantity >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_order_items_qty_pos') THEN
    ALTER TABLE public.marketplace_order_items
      ADD CONSTRAINT marketplace_order_items_qty_pos CHECK (quantity > 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_orders_amounts_nonneg') THEN
    ALTER TABLE public.marketplace_orders
      ADD CONSTRAINT marketplace_orders_amounts_nonneg
      CHECK (subtotal >= 0 AND delivery_fee >= 0 AND total >= 0 AND escrow_upfront >= 0 AND escrow_released >= 0) NOT VALID;
  END IF;
END $$;

-- ── 2c. Column guards (owners cannot self-verify or self-label Organic) ───────
-- SECURITY INVOKER on purpose: `current_user` is 'authenticated'/'anon' for a
-- direct PostgREST write, but the function owner inside a SECURITY DEFINER RPC
-- (e.g. marketplace_set_stall_verification), so RPCs and admins pass through.

CREATE OR REPLACE FUNCTION public.marketplace_guard_stall_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_admin(auth.uid()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.verification_status := 'pending';
      NEW.tier                := 'verified';
      NEW.organic_cert_ref    := NULL;
    ELSE
      NEW.verification_status := OLD.verification_status;
      NEW.tier                := OLD.tier;
      NEW.organic_cert_ref    := OLD.organic_cert_ref;
      NEW.owner_id            := OLD.owner_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_marketplace_guard_stall_fields ON public.marketplace_stalls;
CREATE TRIGGER trg_marketplace_guard_stall_fields
  BEFORE INSERT OR UPDATE ON public.marketplace_stalls
  FOR EACH ROW EXECUTE FUNCTION public.marketplace_guard_stall_fields();

-- A product may only be labelled Organic when its stall is Organic.
CREATE OR REPLACE FUNCTION public.marketplace_guard_product_tier()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_stall_tier text;
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_admin(auth.uid()) THEN
    SELECT tier INTO v_stall_tier FROM public.marketplace_stalls WHERE id = NEW.stall_id;
    IF COALESCE(v_stall_tier, 'verified') <> 'organic' THEN
      NEW.tier := 'verified';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_marketplace_guard_product_tier ON public.marketplace_products;
CREATE TRIGGER trg_marketplace_guard_product_tier
  BEFORE INSERT OR UPDATE ON public.marketplace_products
  FOR EACH ROW EXECUTE FUNCTION public.marketplace_guard_product_tier();

-- ── 3. Row Level Security ─────────────────────────────────────────────────────

ALTER TABLE public.marketplace_stalls          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_stall_standards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_products        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ndc_centres                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_orders          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_escrow_ledger   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_deliveries      ENABLE ROW LEVEL SECURITY;

-- Stalls: verified stalls are public; owners manage (status/tier guarded by
-- trigger above); admins all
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

-- Products: active listings of VERIFIED stalls are public; owner manage; admin all
DROP POLICY IF EXISTS "Public can view active products" ON public.marketplace_products;
CREATE POLICY "Public can view active products" ON public.marketplace_products
  FOR SELECT TO public USING (
    status = 'active' AND EXISTS (
      SELECT 1 FROM public.marketplace_stalls s
      WHERE s.id = marketplace_products.stall_id AND s.verification_status = 'verified'
    )
  );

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

-- NDC centres: active centres public; operators may VIEW their own centre;
-- only admins create/assign/edit centres (operators could previously create
-- their own centre and then release escrow on it).
DROP POLICY IF EXISTS "Public can view active ndc centres" ON public.ndc_centres;
CREATE POLICY "Public can view active ndc centres" ON public.ndc_centres
  FOR SELECT TO public USING (status = 'active');

DROP POLICY IF EXISTS "Operators manage own ndc centre" ON public.ndc_centres;
DROP POLICY IF EXISTS "Operators view own ndc centre" ON public.ndc_centres;
CREATE POLICY "Operators view own ndc centre" ON public.ndc_centres
  FOR SELECT TO authenticated USING (operator_id = auth.uid());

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

-- Order items: buyer, producer, NDC operator (needs them to verify), admin
DROP POLICY IF EXISTS "Order items follow order visibility" ON public.marketplace_order_items;
CREATE POLICY "Order items follow order visibility" ON public.marketplace_order_items
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.marketplace_orders o
    LEFT JOIN public.marketplace_stalls s ON s.id = o.stall_id
    LEFT JOIN public.ndc_centres c ON c.id = o.ndc_id
    WHERE o.id = marketplace_order_items.order_id
      AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid()
           OR c.operator_id = auth.uid() OR is_admin(auth.uid()))
  ));

-- Escrow ledger: buyer, producer, recipient, admin
DROP POLICY IF EXISTS "Escrow visible to order parties" ON public.marketplace_escrow_ledger;
CREATE POLICY "Escrow visible to order parties" ON public.marketplace_escrow_ledger
  FOR SELECT TO authenticated USING (
    recipient_id = auth.uid()
    OR is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.marketplace_orders o
      LEFT JOIN public.marketplace_stalls s ON s.id = o.stall_id
      WHERE o.id = marketplace_escrow_ledger.order_id
        AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid())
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

-- Orders, items, escrow and deliveries are written only through the RPCs below.

-- ── 4. Atomic RPCs ────────────────────────────────────────────────────────────
-- Identity ALWAYS comes from auth.uid() (the caller's JWT), never from a
-- parameter. Earlier versions took p_buyer_id / p_actor_id from the browser,
-- which let any user act as any buyer, NDC operator or admin.

DROP FUNCTION IF EXISTS public.marketplace_create_order(uuid, uuid, jsonb, uuid, numeric);
DROP FUNCTION IF EXISTS public.marketplace_confirm_upfront(uuid, text);
DROP FUNCTION IF EXISTS public.marketplace_release_escrow(uuid, uuid);
DROP FUNCTION IF EXISTS public.marketplace_refund_escrow(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.marketplace_set_stall_verification(uuid, uuid, text, text);

-- Create a bulk order + line items atomically. Prices, totals and the upfront
-- amount are computed here; stock is reserved (decremented) here and restored
-- on refund/cancel. Delivery fee is 0 until a server-side fee rule exists —
-- buyers must not set their own fee.
CREATE OR REPLACE FUNCTION public.marketplace_create_order(
  p_stall_id uuid,
  p_items    jsonb,        -- [{"product_id": uuid, "quantity": number}, ...]
  p_ndc_id   uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_buyer     uuid := auth.uid();
  v_stall     public.marketplace_stalls%ROWTYPE;
  v_item      jsonb;
  v_product   public.marketplace_products%ROWTYPE;
  v_subtotal  numeric := 0;
  v_qty       numeric;
  v_order_id  uuid;
  v_number    text;
  v_upfront   numeric;
BEGIN
  IF v_buyer IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order must contain between 1 and 50 items.');
  END IF;

  SELECT * INTO v_stall FROM public.marketplace_stalls WHERE id = p_stall_id;
  IF NOT FOUND OR v_stall.verification_status <> 'verified' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Stall not found or not verified.');
  END IF;
  IF v_stall.owner_id = v_buyer THEN
    RETURN jsonb_build_object('success', false, 'message', 'You cannot order from your own stall.');
  END IF;

  IF p_ndc_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.ndc_centres WHERE id = p_ndc_id AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Distribution centre not found or inactive.');
  END IF;

  v_number := 'MKT-ORD-' || floor(extract(epoch from now()))::bigint || '-' || substr(md5(random()::text), 1, 6);

  INSERT INTO public.marketplace_orders (buyer_id, stall_id, ndc_id, order_number, status, delivery_fee)
  VALUES (v_buyer, p_stall_id, p_ndc_id, v_number, 'pending', 0)
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_qty := (v_item->>'quantity')::numeric;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Invalid quantity';
    END;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be greater than zero';
    END IF;

    -- Lock the product row so concurrent orders cannot oversell
    SELECT * INTO v_product FROM public.marketplace_products
    WHERE id = (v_item->>'product_id')::uuid
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_item->>'product_id';
    END IF;
    IF v_product.stall_id <> p_stall_id THEN
      RAISE EXCEPTION 'Product % does not belong to this stall', v_product.id;
    END IF;
    IF v_product.status <> 'active' THEN
      RAISE EXCEPTION 'Product % is not available', v_product.name;
    END IF;
    IF v_product.available_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_product.name;
    END IF;

    UPDATE public.marketplace_products
    SET available_quantity = available_quantity - v_qty, updated_at = now()
    WHERE id = v_product.id;

    INSERT INTO public.marketplace_order_items (order_id, product_id, quantity, unit_price, line_total)
    VALUES (v_order_id, v_product.id, v_qty, v_product.price_per_unit, v_qty * v_product.price_per_unit);

    v_subtotal := v_subtotal + (v_qty * v_product.price_per_unit);
  END LOOP;

  IF v_subtotal <= 0 THEN
    RAISE EXCEPTION 'Order total must be greater than zero';
  END IF;

  v_upfront := round(v_subtotal * 0.10, 2);

  UPDATE public.marketplace_orders
  SET subtotal = v_subtotal,
      total = v_subtotal,
      escrow_upfront = v_upfront
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_number,
    'subtotal', v_subtotal,
    'total', v_subtotal,
    'escrow_upfront', v_upfront
  );
END;
$function$;

-- Confirm the 10% upfront payment. SERVICE ROLE ONLY — called by the
-- marketplace-verify-payment Edge Function after it has verified the payment
-- with Flutterwave. Idempotent; a payment reference can confirm one order only.
CREATE OR REPLACE FUNCTION public.marketplace_confirm_upfront(
  p_order_id          uuid,
  p_payment_reference text,
  p_amount_paid       numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders%ROWTYPE;
BEGIN
  IF p_payment_reference IS NULL OR length(trim(p_payment_reference)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Payment reference required.');
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  IF v_order.status <> 'pending' THEN
    IF v_order.payment_reference = p_payment_reference THEN
      RETURN jsonb_build_object('success', true, 'message', 'Order already confirmed.', 'status', v_order.status);
    END IF;
    RETURN jsonb_build_object('success', false, 'message', 'Order is not awaiting payment.', 'status', v_order.status);
  END IF;

  IF EXISTS (SELECT 1 FROM public.marketplace_orders WHERE payment_reference = p_payment_reference) THEN
    RETURN jsonb_build_object('success', false, 'message', 'This payment has already been used for another order.');
  END IF;

  IF COALESCE(p_amount_paid, 0) + 0.01 < v_order.escrow_upfront THEN
    RETURN jsonb_build_object('success', false, 'message', 'Paid amount is less than the required upfront.');
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'paid', payment_reference = p_payment_reference, updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
  VALUES
    (p_order_id, 'HOLD', v_order.escrow_upfront, v_order.escrow_upfront, NULL, 'HELD',
     'MKT-ESC-HOLD-' || p_order_id,
     'Upfront escrow held for order ' || v_order.order_number || ' (' || p_payment_reference || ')');

  RETURN jsonb_build_object('success', true, 'status', 'paid', 'held', v_order.escrow_upfront);
END;
$function$;

-- Release the balance to the producer after NDC verification. Caller must be
-- an admin, or the operator of this order's NDC who is not also the buyer or
-- the producer. Only PAID orders can be released.
--
-- OPEN BUSINESS QUESTION: the buyer only pays the 10% upfront online. Nothing
-- in the system collects the remaining 90%, yet this credits it to the
-- producer's wallet. Do not enable on PROD until it is decided how the 90% is
-- collected (cash at NDC remitted to the platform, a second online payment, …).
CREATE OR REPLACE FUNCTION public.marketplace_release_escrow(
  p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor     uuid := auth.uid();
  v_is_admin  boolean;
  v_order     public.marketplace_orders%ROWTYPE;
  v_owner_id  uuid;
  v_balance   numeric;
  v_new_bal   numeric;
  v_ref       text;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in required.');
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  SELECT owner_id INTO v_owner_id FROM public.marketplace_stalls WHERE id = v_order.stall_id;
  v_is_admin := public.is_admin(v_actor);

  IF NOT v_is_admin THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.ndc_centres c
      WHERE c.id = v_order.ndc_id AND c.operator_id = v_actor
    ) THEN
      RETURN jsonb_build_object('success', false, 'message', 'Not authorized to release escrow.');
    END IF;
    IF v_actor = v_order.buyer_id OR v_actor = v_owner_id THEN
      RETURN jsonb_build_object('success', false, 'message', 'An NDC operator cannot release their own order.');
    END IF;
  END IF;

  IF v_order.status = 'completed' THEN
    RETURN jsonb_build_object('success', true, 'message', 'Escrow already released.', 'status', v_order.status);
  END IF;
  IF v_order.status NOT IN ('paid', 'confirmed', 'dispatched', 'delivered') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only paid orders can be released.', 'status', v_order.status);
  END IF;

  v_balance := round(v_order.total - v_order.escrow_upfront, 2);
  v_ref := 'MKT-ESC-REL-' || p_order_id;

  -- Idempotency pre-check (AGENTS.md §4)
  IF NOT EXISTS (
    SELECT 1 FROM public.wallet_ledger
    WHERE user_id = v_owner_id AND category = 'MARKETPLACE_SALE' AND reference_id = v_ref
  ) THEN
    UPDATE public.profiles
    SET wallet_balance = COALESCE(wallet_balance, 0) + v_balance
    WHERE id = v_owner_id
    RETURNING wallet_balance INTO v_new_bal;

    INSERT INTO public.wallet_ledger
      (user_id, amount, balance_after, entry_type, category, status, reference_id, description)
    VALUES
      (v_owner_id, v_balance, v_new_bal, 'CREDIT', 'MARKETPLACE_SALE', 'AVAILABLE',
       v_ref, 'Marketplace order ' || v_order.order_number || ' escrow released');
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'completed', escrow_released = v_balance, updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.marketplace_escrow_ledger
    (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
  VALUES
    (p_order_id, 'RELEASE', v_balance, v_balance, v_owner_id, 'RELEASED', v_ref,
     'Balance released to producer for order ' || v_order.order_number || ' by ' || v_actor);

  RETURN jsonb_build_object('success', true, 'status', 'completed', 'released', v_balance);
END;
$function$;

-- Cancel an order (admin only). An unpaid order is simply cancelled; a paid
-- one has its upfront credited back to the buyer's wallet. Stock is restored.
CREATE OR REPLACE FUNCTION public.marketplace_refund_escrow(
  p_order_id uuid,
  p_reason   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor   uuid := auth.uid();
  v_order   public.marketplace_orders%ROWTYPE;
  v_new_bal numeric;
  v_ref     text;
  v_paid    boolean;
BEGIN
  IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to refund escrow.');
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found.');
  END IF;

  IF v_order.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', true, 'message', 'Order already cancelled.', 'status', v_order.status);
  END IF;
  IF v_order.status = 'completed' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Escrow already released to the producer; cannot refund.', 'status', v_order.status);
  END IF;

  v_paid := v_order.status <> 'pending';
  v_ref  := 'MKT-ESC-REF-' || p_order_id;

  IF v_paid AND NOT EXISTS (
    SELECT 1 FROM public.wallet_ledger
    WHERE user_id = v_order.buyer_id AND category = 'MARKETPLACE_REFUND' AND reference_id = v_ref
  ) THEN
    UPDATE public.profiles
    SET wallet_balance = COALESCE(wallet_balance, 0) + v_order.escrow_upfront
    WHERE id = v_order.buyer_id
    RETURNING wallet_balance INTO v_new_bal;

    INSERT INTO public.wallet_ledger
      (user_id, amount, balance_after, entry_type, category, status, reference_id, description)
    VALUES
      (v_order.buyer_id, v_order.escrow_upfront, v_new_bal, 'CREDIT', 'MARKETPLACE_REFUND', 'AVAILABLE',
       v_ref, 'Marketplace order ' || v_order.order_number || ' escrow refunded');

    INSERT INTO public.marketplace_escrow_ledger
      (order_id, entry_type, amount, balance_after, recipient_id, status, reference_id, description)
    VALUES
      (p_order_id, 'REFUND', v_order.escrow_upfront, v_order.escrow_upfront, v_order.buyer_id, 'REFUNDED',
       v_ref, COALESCE(p_reason, 'Escrow refunded to buyer') || ' (by ' || v_actor || ')');
  END IF;

  -- Return reserved stock
  UPDATE public.marketplace_products p
  SET available_quantity = p.available_quantity + i.quantity, updated_at = now()
  FROM public.marketplace_order_items i
  WHERE i.order_id = p_order_id AND i.product_id = p.id;

  UPDATE public.marketplace_orders SET status = 'cancelled', updated_at = now() WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'success', true, 'status', 'cancelled',
    'refunded', CASE WHEN v_paid THEN v_order.escrow_upfront ELSE 0 END
  );
END;
$function$;

-- Admin sets a stall's verification status + tier. Organic only with a cert ref.
CREATE OR REPLACE FUNCTION public.marketplace_set_stall_verification(
  p_stall_id         uuid,
  p_status           text,
  p_organic_cert_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_cert  text := NULLIF(trim(COALESCE(p_organic_cert_ref, '')), '');
BEGIN
  IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not authorized to verify stalls.');
  END IF;

  IF p_status NOT IN ('pending','verified','rejected') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid verification status.');
  END IF;

  UPDATE public.marketplace_stalls
  SET verification_status = p_status,
      organic_cert_ref = CASE WHEN p_status = 'verified' THEN v_cert ELSE organic_cert_ref END,
      tier = CASE
               WHEN p_status = 'verified' AND v_cert IS NOT NULL THEN 'organic'
               WHEN p_status = 'verified' THEN 'verified'
               ELSE tier
             END,
      updated_at = now()
  WHERE id = p_stall_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Stall not found.');
  END IF;

  -- Products of a non-organic stall cannot carry the Organic label
  UPDATE public.marketplace_products p
  SET tier = 'verified', updated_at = now()
  FROM public.marketplace_stalls s
  WHERE s.id = p_stall_id AND p.stall_id = s.id AND s.tier <> 'organic' AND p.tier = 'organic';

  RETURN jsonb_build_object('success', true, 'status', p_status);
END;
$function$;

-- ── 5. Execute privileges ─────────────────────────────────────────────────────
-- Postgres grants EXECUTE to PUBLIC on new functions, and Supabase also grants
-- it to anon/authenticated by default — so revoke explicitly, then grant back
-- only what each caller needs.

REVOKE ALL ON FUNCTION public.marketplace_create_order(uuid, jsonb, uuid)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_confirm_upfront(uuid, text, numeric)       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_release_escrow(uuid)                       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_refund_escrow(uuid, text)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_set_stall_verification(uuid, text, text)   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_guard_stall_fields()                       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_guard_product_tier()                       FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.marketplace_create_order(uuid, jsonb, uuid)          TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_confirm_upfront(uuid, text, numeric)     TO service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_release_escrow(uuid)                     TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_refund_escrow(uuid, text)                TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_set_stall_verification(uuid, text, text) TO authenticated, service_role;
