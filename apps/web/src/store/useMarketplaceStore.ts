import { create } from "zustand";
import { persist } from "zustand/middleware";
import { supabase } from "@/lib/supabaseClient";
import type {
  MarketplaceStall,
  MarketplaceProduct,
  MarketplaceOrder,
  MarketplaceOrderItem,
  MarketplaceOrderEvent,
  NdcCentre,
  StallVerificationStatus,
} from "@shared";
import { isProductOnSale, getProductStatePrices } from "@shared";
import { DEMO_PRODUCTS, DEMO_STALL } from "./marketplaceDemoData";

// ── Local shapes ─────────────────────────────────────────────────────────────

export interface CartItem {
  product: MarketplaceProduct;
  quantity: number;
  stallId: string;
  /** State the buyer is buying from (each state has its own price). */
  state: string;
  /** Price per unit for this state. */
  unitPrice: number;
}

/** Stable identifier for a cart line: one line per product + state. */
export function cartLineKey(productId: string, state: string): string {
  return `${productId}::${state}`;
}

export interface StallStandard {
  id: string;
  stall_id: string;
  doc_type: string;
  file_url: string;
  notes: string | null;
  uploaded_by: string | null;
  created_at: string;
}

/** Buyer contact details an NDC operator / vendor needs to identify a collector. */
export interface OrderBuyer {
  id: string;
  full_name: string | null;
  phone: string | null;
  member_id: string | null;
  email: string | null;
  state: string | null;
  lga: string | null;
}

export interface MarketplaceOrderWithItems extends MarketplaceOrder {
  items?: Array<MarketplaceOrderItem & { product_name?: string; unit?: string }>;
  stall?: Pick<MarketplaceStall, "id" | "display_name" | "slug" | "tier"> | null;
  ndc?: Pick<NdcCentre, "id" | "name" | "address"> | null;
  buyer?: OrderBuyer | null;
  events?: MarketplaceOrderEvent[];
}

export interface MarketplaceState {
  // Public browse
  stalls: MarketplaceStall[];
  products: MarketplaceProduct[];
  ndcCentres: NdcCentre[];
  browseLoading: boolean;
  browseLoaded: boolean;

  // Producer
  myStall: MarketplaceStall | null;
  myProducts: MarketplaceProduct[];
  myStandards: StallStandard[];
  producerLoading: boolean;

  // Orders
  buyerOrders: MarketplaceOrderWithItems[];
  ndcOrders: MarketplaceOrderWithItems[];
  stallOrders: MarketplaceOrderWithItems[];
  ordersLoading: boolean;

  // Cart (client-side only)
  cart: CartItem[];
  // Wishlist (client-side only)
  wishlist: MarketplaceProduct[];

  // ── Actions ──
  fetchBrowse: (force?: boolean) => Promise<void>;
  fetchMyStall: (userId: string) => Promise<void>;
  saveStall: (payload: Partial<MarketplaceStall> & { owner_id: string }) => Promise<MarketplaceStall | null>;
  fetchMyProducts: (stallId: string) => Promise<void>;
  saveProduct: (payload: Partial<MarketplaceProduct> & { stall_id: string }) => Promise<MarketplaceProduct | null>;
  deleteProduct: (productId: string) => Promise<void>;
  fetchStandards: (stallId: string) => Promise<void>;
  addStandard: (payload: Omit<StallStandard, "id" | "created_at">) => Promise<void>;

  /**
   * Adds to the cart for a given state (capped at stock).
   * Returns the quantity now in the cart for that product + state.
   */
  addToCart: (product: MarketplaceProduct, quantity?: number, state?: string, unitPrice?: number) => number;
  updateCartQty: (lineKey: string, quantity: number) => void;
  removeFromCart: (lineKey: string) => void;
  clearCart: () => void;

  /** Adds/removes a product from the wishlist. Returns true if now saved. */
  toggleWishlist: (product: MarketplaceProduct) => boolean;

  fetchBuyerOrders: (userId: string) => Promise<void>;
  fetchNdcOrders: (operatorId: string) => Promise<void>;
  fetchStallOrders: (stallId: string) => Promise<void>;
}

export const useMarketplaceStore = create<MarketplaceState>()(
  persist(
  (set, get) => ({
  stalls: [],
  products: [],
  ndcCentres: [],
  browseLoading: false,
  browseLoaded: false,

  myStall: null,
  myProducts: [],
  myStandards: [],
  producerLoading: false,

  buyerOrders: [],
  ndcOrders: [],
  stallOrders: [],
  ordersLoading: false,

  cart: [],

  wishlist: [],

  // ── Public browse ──────────────────────────────────────────────────────────
  fetchBrowse: async (force = false) => {
    if (!force && get().browseLoaded) return;
    set({ browseLoading: true });
    try {
      const [{ data: stalls }, { data: products }, { data: ndcCentres }] = await Promise.all([
        supabase
          .from("marketplace_stalls")
          .select("*")
          .eq("verification_status", "verified")
          .order("display_name", { ascending: true }),
        supabase
          .from("marketplace_products")
          .select("*")
          .eq("status", "active")
          .order("created_at", { ascending: false }),
        supabase
          .from("ndc_centres")
          .select("*")
          .eq("status", "active")
          .order("name", { ascending: true }),
      ]);
      const realStalls = (stalls as MarketplaceStall[]) || [];
      // Admins and stall owners can read unapproved products; the public
      // marketplace shows only those with admin-approved prices.
      const realProducts = ((products as MarketplaceProduct[]) || []).filter(isProductOnSale);
      // In development, fall back to a sample catalogue so the cards can be
      // tested before any real producer publishes a listing.
      const useDemo = import.meta.env.DEV && realProducts.length === 0;
      set({
        stalls: useDemo ? [...realStalls, DEMO_STALL] : realStalls,
        products: useDemo ? DEMO_PRODUCTS : realProducts,
        ndcCentres: (ndcCentres as NdcCentre[]) || [],
        browseLoading: false,
        browseLoaded: true,
      });
    } catch (err) {
      console.error("[useMarketplaceStore] fetchBrowse failed:", err);
      set({ browseLoading: false });
    }
  },

  // ── Producer ───────────────────────────────────────────────────────────────
  fetchMyStall: async (userId: string) => {
    if (!userId) return;
    set({ producerLoading: true });
    try {
      const { data } = await supabase
        .from("marketplace_stalls")
        .select("*")
        .eq("owner_id", userId)
        .maybeSingle();
      set({ myStall: (data as MarketplaceStall) || null, producerLoading: false });
      if (data?.id) {
        await get().fetchMyProducts((data as MarketplaceStall).id);
        await get().fetchStandards((data as MarketplaceStall).id);
      }
    } catch (err) {
      console.error("[useMarketplaceStore] fetchMyStall failed:", err);
      set({ producerLoading: false });
    }
  },

  saveStall: async (payload) => {
    try {
      const clean = {
        owner_id: payload.owner_id,
        stall_type: payload.stall_type ?? "individual_farmer",
        farm_id: payload.farm_id ?? null,
        display_name: payload.display_name ?? "",
        slug: payload.slug ?? "",
        tier: payload.tier ?? "verified",
        bio: payload.bio ?? null,
        state: payload.state ?? null,
        lga: payload.lga ?? null,
        address: payload.address ?? null,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = payload.id
        ? await supabase
            .from("marketplace_stalls")
            .update(clean)
            .eq("id", payload.id)
            .select("*")
            .single()
        : await supabase
            .from("marketplace_stalls")
            .insert(clean)
            .select("*")
            .single();
      if (error) throw error;
      set({ myStall: data as MarketplaceStall });
      return data as MarketplaceStall;
    } catch (err) {
      console.error("[useMarketplaceStore] saveStall failed:", err);
      throw err;
    }
  },

  fetchMyProducts: async (stallId: string) => {
    if (!stallId) return;
    const { data } = await supabase
      .from("marketplace_products")
      .select("*")
      .eq("stall_id", stallId)
      .order("created_at", { ascending: false });
    set({ myProducts: (data as MarketplaceProduct[]) || [] });
  },

  saveProduct: async (payload) => {
    try {
      // ── Slug deduplication ─────────────────────────────────────────────────
      // The slug must be unique within a stall. When creating a product (or
      // editing one whose name changed), look up all existing slugs for this
      // stall and append a numeric suffix (-2, -3, …) until we find a free one.
      const baseSlug = payload.slug ?? "";
      let uniqueSlug = baseSlug;

      if (baseSlug) {
        // Fetch every slug in this stall that starts with the base slug, then
        // find a free candidate locally — avoids a round-trip per suffix.
        const { data: existing } = await supabase
          .from("marketplace_products")
          .select("id, slug")
          .eq("stall_id", payload.stall_id)
          .like("slug", `${baseSlug}%`);

        if (existing && existing.length > 0) {
          // Build a set of taken slugs, excluding the product being edited so
          // renaming to its own slug is always allowed.
          const taken = new Set(
            existing
              .filter((r) => r.id !== payload.id)
              .map((r) => r.slug as string),
          );

          if (taken.has(uniqueSlug)) {
            let counter = 2;
            while (taken.has(`${baseSlug}-${counter}`)) counter++;
            uniqueSlug = `${baseSlug}-${counter}`;
          }
        }
      }

      const clean = {
        stall_id: payload.stall_id,
        name: payload.name ?? "",
        slug: uniqueSlug,
        description: payload.description ?? null,
        category: payload.category ?? null,
        tier: payload.tier ?? "verified",
        unit: payload.unit ?? "kg",
        // Suppliers only propose a price; the selling price is set when an
        // admin approves it (enforced by a database trigger).
        proposed_price: payload.proposed_price ?? null,
        available_quantity: payload.available_quantity ?? 0,
        harvest_schedule: payload.harvest_schedule ?? null,
        images: payload.images ?? [],
        state_prices: payload.state_prices ?? [],
        status: payload.status ?? "draft",
        updated_at: new Date().toISOString(),
      };
      const { data, error } = payload.id
        ? await supabase
            .from("marketplace_products")
            .update(clean)
            .eq("id", payload.id)
            .select("*")
            .single()
        : await supabase
            .from("marketplace_products")
            .insert(clean)
            .select("*")
            .single();
      if (error) throw error;
      await get().fetchMyProducts(payload.stall_id);
      return data as MarketplaceProduct;
    } catch (err) {
      console.error("[useMarketplaceStore] saveProduct failed:", err);
      throw err;
    }
  },

  deleteProduct: async (productId: string) => {
    const { error } = await supabase.from("marketplace_products").delete().eq("id", productId);
    if (error) throw error;
    set({ myProducts: get().myProducts.filter((p) => p.id !== productId) });
  },

  fetchStandards: async (stallId: string) => {
    if (!stallId) return;
    const { data } = await supabase
      .from("marketplace_stall_standards")
      .select("*")
      .eq("stall_id", stallId)
      .order("created_at", { ascending: false });
    set({ myStandards: (data as StallStandard[]) || [] });
  },

  addStandard: async (payload) => {
    const { error } = await supabase.from("marketplace_stall_standards").insert(payload);
    if (error) throw error;
    await get().fetchStandards(payload.stall_id);
  },

  // ── Cart ───────────────────────────────────────────────────────────────────
  addToCart: (product, quantity = 1, state, unitPrice) => {
    // Products from any number of vendors can sit in one cart; checkout
    // splits it into one order per vendor. Each state is its own line, so a
    // buyer can take some from one state and some from another.
    // Never more than the seller has in stock.
    const rows = getProductStatePrices(product);
    const resolvedState = state ?? rows[0]?.state ?? "";
    const resolvedPrice =
      unitPrice ?? rows.find((r) => r.state === resolvedState)?.price ?? product.price_per_unit;
    const key = cartLineKey(product.id, resolvedState);
    const cart = get().cart.map((c) => ({ ...c }));
    const existing = cart.find((c) => cartLineKey(c.product.id, c.state) === key);
    const wanted = (existing?.quantity ?? 0) + Math.max(1, Math.floor(quantity));
    const finalQty = capToStock(wanted, product.available_quantity);
    if (existing) {
      existing.quantity = finalQty;
      existing.product = product; // refresh price/stock snapshot
      existing.unitPrice = resolvedPrice;
    } else {
      cart.push({
        product,
        quantity: finalQty,
        stallId: product.stall_id,
        state: resolvedState,
        unitPrice: resolvedPrice,
      });
    }
    set({ cart });
    return finalQty;
  },

  updateCartQty: (lineKey, quantity) => {
    const cart = get()
      .cart.map((c) =>
        cartLineKey(c.product.id, c.state) === lineKey
          ? { ...c, quantity: capToStock(Math.floor(quantity), c.product.available_quantity) }
          : c,
      )
      .filter((c) => c.quantity > 0);
    set({ cart });
  },

  removeFromCart: (lineKey) => {
    set({ cart: get().cart.filter((c) => cartLineKey(c.product.id, c.state) !== lineKey) });
  },

  clearCart: () => set({ cart: [] }),

  // ── Wishlist ───────────────────────────────────────────────────────────────
  toggleWishlist: (product) => {
    const wishlist = get().wishlist;
    const exists = wishlist.some((p) => p.id === product.id);
    set({
      wishlist: exists ? wishlist.filter((p) => p.id !== product.id) : [...wishlist, product],
    });
    return !exists;
  },

  // ── Orders ─────────────────────────────────────────────────────────────────
  // RLS decides what each person can see; these only choose the filter.
  fetchBuyerOrders: async (userId: string) => {
    if (!userId) return;
    set({ ordersLoading: true });
    try {
      const { data } = await supabase
        .from("marketplace_orders")
        .select("*")
        .eq("buyer_id", userId)
        .neq("status", "pending")
        .order("created_at", { ascending: false });
      set({ buyerOrders: await enrichOrders((data as MarketplaceOrder[]) || []), ordersLoading: false });
    } catch (err) {
      console.error("[useMarketplaceStore] fetchBuyerOrders failed:", err);
      set({ ordersLoading: false });
    }
  },

  fetchNdcOrders: async (operatorId: string) => {
    if (!operatorId) return;
    set({ ordersLoading: true });
    try {
      const { data: centres } = await supabase
        .from("ndc_centres")
        .select("id")
        .eq("operator_id", operatorId);
      const centreIds = ((centres as { id: string }[] | null) || []).map((c) => c.id);
      if (!centreIds.length) {
        set({ ndcOrders: [], ordersLoading: false });
        return;
      }
      const { data } = await supabase
        .from("marketplace_orders")
        .select("*")
        .in("ndc_id", centreIds)
        .neq("status", "pending")
        .order("created_at", { ascending: false });
      set({ ndcOrders: await enrichOrders((data as MarketplaceOrder[]) || []), ordersLoading: false });
    } catch (err) {
      console.error("[useMarketplaceStore] fetchNdcOrders failed:", err);
      set({ ordersLoading: false });
    }
  },

  fetchStallOrders: async (stallId: string) => {
    if (!stallId) return;
    set({ ordersLoading: true });
    try {
      const { data } = await supabase
        .from("marketplace_orders")
        .select("*")
        .eq("stall_id", stallId)
        .neq("status", "pending")
        .order("created_at", { ascending: false });
      set({ stallOrders: await enrichOrders((data as MarketplaceOrder[]) || []), ordersLoading: false });
    } catch (err) {
      console.error("[useMarketplaceStore] fetchStallOrders failed:", err);
      set({ ordersLoading: false });
    }
  },
  }),
  {
    // Keep only the cart and wishlist between visits (so a refresh or logging in
    // does not empty them). Prices are re-checked by the server at checkout.
    name: "agroheal-marketplace-cart",
    version: 2,
    partialize: (state) => ({ cart: state.cart, wishlist: state.wishlist }),
    // v1 lines had no state/price. Carry them over with the product's base price.
    migrate: (persisted: any) => {
      const cart = (persisted?.cart ?? []).map((c: any) => ({
        ...c,
        state: c.state ?? getProductStatePrices(c.product)[0]?.state ?? "",
        unitPrice:
          c.unitPrice ??
          getProductStatePrices(c.product).find((r) => r.state === (c.state ?? ""))?.price ??
          c.product?.price_per_unit ??
          0,
      }));
      return { ...persisted, cart };
    },
  },
  ),
);

/** Caps a cart quantity at the stock the seller listed (if any). */
function capToStock(quantity: number, stock: number | null | undefined): number {
  const q = Number.isFinite(quantity) ? quantity : 0;
  return stock != null && stock > 0 ? Math.min(q, Math.floor(stock)) : q;
}

type StallRow = NonNullable<MarketplaceOrderWithItems["stall"]>;
type NdcRow = NonNullable<MarketplaceOrderWithItems["ndc"]>;
type ProductNameRow = { id: string; name: string; unit: string };

// Attach stall, NDC, line items (with product names), buyer contact and the order timeline.
async function enrichOrders(list: MarketplaceOrder[]): Promise<MarketplaceOrderWithItems[]> {
  if (!list.length) return [];
  const orderIds = list.map((o) => o.id);
  const stallIds = Array.from(new Set(list.map((o) => o.stall_id)));
  const ndcIds = Array.from(new Set(list.map((o) => o.ndc_id).filter(Boolean))) as string[];
  const buyerIds = Array.from(new Set(list.map((o) => o.buyer_id).filter(Boolean))) as string[];

  const [stallsRes, ndcRes, itemsRes, eventsRes, buyersRes] = await Promise.all([
    supabase.from("marketplace_stalls").select("id, display_name, slug, tier").in("id", stallIds),
    ndcIds.length
      ? supabase.from("ndc_centres").select("id, name, address").in("id", ndcIds)
      : Promise.resolve({ data: [] as NdcRow[] }),
    supabase.from("marketplace_order_items").select("*").in("order_id", orderIds),
    supabase
      .from("marketplace_order_events")
      .select("id, order_id, event_type, message, amount, created_at")
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    buyerIds.length
      ? supabase
          .from("profiles")
          .select("id, full_name, phone, member_id, email, state, lga")
          .in("id", buyerIds)
      : Promise.resolve({ data: [] as OrderBuyer[] }),
  ]);

  const items = (itemsRes.data as MarketplaceOrderItem[]) || [];
  const productIds = Array.from(new Set(items.map((i) => i.product_id)));
  const { data: products } = productIds.length
    ? await supabase.from("marketplace_products").select("id, name, unit").in("id", productIds)
    : { data: [] as ProductNameRow[] };

  const stallMap = new Map(((stallsRes.data as StallRow[] | null) || []).map((s) => [s.id, s]));
  const ndcMap = new Map(((ndcRes.data as NdcRow[] | null) || []).map((n) => [n.id, n]));
  const productMap = new Map(((products as ProductNameRow[] | null) || []).map((p) => [p.id, p]));
  const buyerMap = new Map(((buyersRes.data as OrderBuyer[] | null) || []).map((b) => [b.id, b]));
  const events = (eventsRes.data as MarketplaceOrderEvent[]) || [];

  return list.map((o) => ({
    ...o,
    stall: stallMap.get(o.stall_id) ?? null,
    ndc: o.ndc_id ? ndcMap.get(o.ndc_id) ?? null : null,
    buyer: buyerMap.get(o.buyer_id) ?? null,
    items: items
      .filter((i) => i.order_id === o.id)
      .map((i) => ({
        ...i,
        product_name: productMap.get(i.product_id)?.name,
        unit: productMap.get(i.product_id)?.unit,
      })),
    events: events.filter((e) => e.order_id === o.id),
  }));
}

/** Cart lines grouped by vendor, in the order they were added. */
export function groupCartByStall(cart: CartItem[]): Array<{ stallId: string; items: CartItem[]; subtotal: number }> {
  const groups: Array<{ stallId: string; items: CartItem[]; subtotal: number }> = [];
  for (const c of cart) {
    let g = groups.find((x) => x.stallId === c.stallId);
    if (!g) {
      g = { stallId: c.stallId, items: [], subtotal: 0 };
      groups.push(g);
    }
    g.items.push(c);
    g.subtotal += c.unitPrice * c.quantity;
  }
  return groups;
}

// ── Selectors / helpers ──────────────────────────────────────────────────────

export function getCartTotal(cart: CartItem[]): number {
  return cart.reduce((sum, c) => sum + c.unitPrice * c.quantity, 0);
}

export function getCartCount(cart: CartItem[]): number {
  return cart.reduce((sum, c) => sum + c.quantity, 0);
}

export function isVerifiedStall(status: StallVerificationStatus): boolean {
  return status === "verified";
}
