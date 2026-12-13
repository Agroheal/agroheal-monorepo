import { create } from "zustand";
import { supabase } from "@/lib/supabaseClient";
import apiClient from "@/lib/apiClient";
import type {
  MarketplaceStall,
  MarketplaceProduct,
  MarketplaceOrder,
  MarketplaceOrderItem,
  NdcCentre,
  StallVerificationStatus,
} from "@shared";

// ── Local shapes ─────────────────────────────────────────────────────────────

export interface CartItem {
  product: MarketplaceProduct;
  quantity: number;
  stallId: string;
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

export interface MarketplaceOrderWithItems extends MarketplaceOrder {
  items?: MarketplaceOrderItem[];
  stall?: Pick<MarketplaceStall, "id" | "display_name" | "slug" | "tier"> | null;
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
  ordersLoading: boolean;

  // Cart (client-side only)
  cart: CartItem[];

  // ── Actions ──
  fetchBrowse: (force?: boolean) => Promise<void>;
  fetchMyStall: (userId: string) => Promise<void>;
  saveStall: (payload: Partial<MarketplaceStall> & { owner_id: string }) => Promise<MarketplaceStall | null>;
  fetchMyProducts: (stallId: string) => Promise<void>;
  saveProduct: (payload: Partial<MarketplaceProduct> & { stall_id: string }) => Promise<MarketplaceProduct | null>;
  deleteProduct: (productId: string) => Promise<void>;
  fetchStandards: (stallId: string) => Promise<void>;
  addStandard: (payload: Omit<StallStandard, "id" | "created_at">) => Promise<void>;

  addToCart: (product: MarketplaceProduct, quantity?: number) => void;
  updateCartQty: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;

  fetchBuyerOrders: (userId: string) => Promise<void>;
  fetchNdcOrders: (operatorId: string) => Promise<void>;
  releaseEscrow: (orderId: string, actorId: string) => Promise<void>;
  refundEscrow: (orderId: string, actorId: string, reason?: string) => Promise<void>;
}

export const useMarketplaceStore = create<MarketplaceState>((set, get) => ({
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
  ordersLoading: false,

  cart: [],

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
      set({
        stalls: (stalls as MarketplaceStall[]) || [],
        products: (products as MarketplaceProduct[]) || [],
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
      const clean = {
        stall_id: payload.stall_id,
        name: payload.name ?? "",
        slug: payload.slug ?? "",
        description: payload.description ?? null,
        category: payload.category ?? null,
        tier: payload.tier ?? "verified",
        unit: payload.unit ?? "kg",
        price_per_unit: payload.price_per_unit ?? 0,
        available_quantity: payload.available_quantity ?? 0,
        harvest_schedule: payload.harvest_schedule ?? null,
        images: payload.images ?? [],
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
  addToCart: (product, quantity = 1) => {
    const cart = [...get().cart];
    // One stall per order — switching stalls replaces the cart.
    const stallId = product.stall_id;
    const sameStall = cart.every((c) => c.stallId === stallId);
    const base = sameStall ? cart : [];
    const existing = base.find((c) => c.product.id === product.id);
    if (existing) {
      existing.quantity += quantity;
    } else {
      base.push({ product, quantity, stallId });
    }
    set({ cart: [...base] });
  },

  updateCartQty: (productId, quantity) => {
    const cart = get()
      .cart.map((c) => (c.product.id === productId ? { ...c, quantity } : c))
      .filter((c) => c.quantity > 0);
    set({ cart });
  },

  removeFromCart: (productId) => {
    set({ cart: get().cart.filter((c) => c.product.id !== productId) });
  },

  clearCart: () => set({ cart: [] }),

  // ── Orders ─────────────────────────────────────────────────────────────────
  fetchBuyerOrders: async (userId: string) => {
    if (!userId) return;
    set({ ordersLoading: true });
    try {
      const { data: orders } = await supabase
        .from("marketplace_orders")
        .select("*")
        .eq("buyer_id", userId)
        .order("created_at", { ascending: false });

      const list = (orders as MarketplaceOrder[]) || [];
      const stallIds = Array.from(new Set(list.map((o) => o.stall_id)));
      let stallMap: Record<string, MarketplaceOrderWithItems["stall"]> = {};
      if (stallIds.length) {
        const { data: stalls } = await supabase
          .from("marketplace_stalls")
          .select("id, display_name, slug, tier")
          .in("id", stallIds);
        stallMap = Object.fromEntries((stalls || []).map((s: any) => [s.id, s]));
      }
      set({
        buyerOrders: list.map((o) => ({ ...o, stall: stallMap[o.stall_id] ?? null })),
        ordersLoading: false,
      });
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

      const centreIds = (centres || []).map((c: any) => c.id);
      if (!centreIds.length) {
        set({ ndcOrders: [], ordersLoading: false });
        return;
      }

      const { data: orders } = await supabase
        .from("marketplace_orders")
        .select("*")
        .in("ndc_id", centreIds)
        .order("created_at", { ascending: false });

      const list = (orders as MarketplaceOrder[]) || [];
      const stallIds = Array.from(new Set(list.map((o) => o.stall_id)));
      let stallMap: Record<string, MarketplaceOrderWithItems["stall"]> = {};
      if (stallIds.length) {
        const { data: stalls } = await supabase
          .from("marketplace_stalls")
          .select("id, display_name, slug, tier")
          .in("id", stallIds);
        stallMap = Object.fromEntries((stalls || []).map((s: any) => [s.id, s]));
      }
      set({
        ndcOrders: list.map((o) => ({ ...o, stall: stallMap[o.stall_id] ?? null })),
        ordersLoading: false,
      });
    } catch (err) {
      console.error("[useMarketplaceStore] fetchNdcOrders failed:", err);
      set({ ordersLoading: false });
    }
  },

  releaseEscrow: async (orderId, actorId) => {
    await apiClient.marketplace.releaseEscrow(orderId, actorId);
    set({
      ndcOrders: get().ndcOrders.map((o) =>
        o.id === orderId ? { ...o, status: "completed" } : o,
      ),
    });
  },

  refundEscrow: async (orderId, actorId, reason) => {
    await apiClient.marketplace.refundEscrow(orderId, actorId, reason);
    set({
      ndcOrders: get().ndcOrders.map((o) =>
        o.id === orderId ? { ...o, status: "cancelled" } : o,
      ),
      buyerOrders: get().buyerOrders.map((o) =>
        o.id === orderId ? { ...o, status: "cancelled" } : o,
      ),
    });
  },
}));

// ── Selectors / helpers ──────────────────────────────────────────────────────

export function getCartTotal(cart: CartItem[]): number {
  return cart.reduce((sum, c) => sum + c.product.price_per_unit * c.quantity, 0);
}

export function getCartCount(cart: CartItem[]): number {
  return cart.reduce((sum, c) => sum + c.quantity, 0);
}

export function isVerifiedStall(status: StallVerificationStatus): boolean {
  return status === "verified";
}
