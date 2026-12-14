import type {
  MarketplaceProduct,
  MarketplaceProductStatus,
  MarketplaceStall,
} from "@shared";

export const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const textareaClass =
  "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export const PRODUCT_STATUS_LABELS: Record<MarketplaceProductStatus, string> = {
  draft: "Draft",
  active: "Active",
  out_of_stock: "Out of Stock",
  archived: "Archived",
};

/** What each product status means, shown next to the status picker. */
export const PRODUCT_STATUS_HELP: Record<MarketplaceProductStatus, string> = {
  draft: "Only you can see it. Use this while you are still filling it in.",
  active: "Ready to sell. Buyers see it once your stall is verified and the price is approved.",
  out_of_stock: "Hidden from buyers until you set it back to Active.",
  archived: "Hidden and no longer sold. Use this instead of deleting a product that has orders.",
};

export const PRODUCT_STATUSES = Object.keys(
  PRODUCT_STATUS_LABELS,
) as MarketplaceProductStatus[];

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type VisibilityTone = "live" | "waiting" | "action" | "hidden";

export interface ProductVisibility {
  tone: VisibilityTone;
  label: string;
  reason: string;
}

/**
 * Mirrors the database rule for what buyers can see
 * ("Public can view active products" in marketplace_v2_flow.sql), and says in
 * plain words what is still missing.
 */
export function getProductVisibility(
  product: MarketplaceProduct,
  stall: MarketplaceStall,
): ProductVisibility {
  if (product.status === "archived") {
    return { tone: "hidden", label: "Archived", reason: "You archived this product." };
  }
  if (product.status === "draft") {
    return {
      tone: "action",
      label: "Draft",
      reason: "Change the status to Active when it is ready to sell.",
    };
  }
  if (product.status === "out_of_stock") {
    return {
      tone: "hidden",
      label: "Out of stock",
      reason: "Hidden from buyers. Update the quantity and set it back to Active.",
    };
  }
  if (product.price_status === "rejected" && product.supplier_price == null) {
    return {
      tone: "action",
      label: "Price not approved",
      reason: product.price_note
        ? `AgroHeal said: ${product.price_note}. Edit the product and propose a new price.`
        : "Edit the product and propose a new price.",
    };
  }
  if (product.supplier_price == null || !(product.price_per_unit > 0)) {
    return {
      tone: "waiting",
      label: "Waiting for price approval",
      reason: "AgroHeal is reviewing your price. Nothing for you to do yet.",
    };
  }
  if (stall.verification_status !== "verified") {
    return {
      tone: "waiting",
      label: "Waiting for stall verification",
      reason:
        stall.verification_status === "rejected"
          ? "Your stall was not verified. Contact AgroHeal support."
          : "Buyers will see it as soon as AgroHeal verifies your stall.",
    };
  }
  if (product.available_quantity <= 0) {
    return {
      tone: "action",
      label: "No stock left",
      reason: "Buyers can see it but cannot order. Edit the product and add the quantity you have.",
    };
  }
  return { tone: "live", label: "Live — buyers can order", reason: "This product is on sale." };
}

export const VISIBILITY_CLASSES: Record<VisibilityTone, string> = {
  live: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
  waiting: "border-amber-500/40 bg-amber-500/10 text-amber-700",
  action: "border-red-500/40 bg-red-500/10 text-red-700",
  hidden: "border-gray-300 bg-gray-100 text-gray-600",
};

/** Readable message from anything thrown (Error, Supabase error, string). */
export function errorMessage(err: unknown, fallback = "Please try again."): string {
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg) return msg;
  }
  return typeof err === "string" && err ? err : fallback;
}

/** Length limits for the seller's free-text fields (characters). */
export const PRODUCT_DESCRIPTION_MAX = 1000;
export const STALL_BIO_MAX = 500;
