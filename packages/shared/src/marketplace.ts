/**
 * Green Card Marketplace — shared domain types & helpers.
 *
 * Producer–Consumer superstructure connecting individual farmers, LGA group farms,
 * food processors and consumer neighbourhoods. See docs/MARKETPLACE.md and prd.md.
 *
 * These are type/constant definitions only — no database access. Financial logic
 * lives in Postgres RPCs and Edge Functions, never on the client.
 */

// ── Enumerations ───────────────────────────────────────────────────────────────

/** Who is behind a stall. */
export type StallType = "individual_farmer" | "group_farm" | "processor";

/** Product classification. Organic == certified; Verified == authentic & traceable. */
export type ProductTier = "organic" | "verified";

/** Admin verification state of a stall. */
export type StallVerificationStatus = "pending" | "verified" | "rejected";

/** Listing lifecycle state. */
export type MarketplaceProductStatus = "draft" | "active" | "out_of_stock" | "archived";

/** Bulk-order lifecycle. */
export type MarketplaceOrderStatus =
  | "pending"
  | "paid"
  | "confirmed"
  | "dispatched"
  | "delivered"
  | "completed"
  | "cancelled"
  | "disputed";

/** Escrow movement kind. */
export type EscrowEntryType = "HOLD" | "RELEASE" | "REFUND" | "PAYOUT" | "FORFEIT";

/** Escrow entry settlement state. */
export type EscrowEntryStatus = "HELD" | "RELEASED" | "REFUNDED" | "FORFEITED";

/** Neighbourhood Distribution Centre state. */
export type NdcStatus = "active" | "inactive";

/** Review state of a member's application to register a new NDC under a headquarters. */
export type NdcApplicationStatus = "pending" | "approved" | "rejected";

// ── Display labels ─────────────────────────────────────────────────────────────

export const PRODUCT_TIER_LABELS: Record<ProductTier, string> = {
  organic: "Green Card Organic",
  verified: "Green Card Verified",
};

export const STALL_TYPE_LABELS: Record<StallType, string> = {
  individual_farmer: "Individual Farmer",
  group_farm: "LGA Group Farm",
  processor: "Food Processor",
};

// ── Escrow model ───────────────────────────────────────────────────────────────
// Buyer pays an upfront deposit to place a bulk order; the balance is released to
// the producer after Neighbourhood Distribution Centre (NDC) verification.
// NOTE: percentages follow the pitch deck / project notes — confirm against the
// final signed spec before enforcing (see docs/MARKETPLACE.md §7).

export const MARKETPLACE_ESCROW_UPFRONT_PERCENT = 10;
export const MARKETPLACE_ESCROW_BALANCE_PERCENT = 90;

export interface EscrowSplit {
  /** Amount paid upfront (e.g. 10%). */
  upfront: number;
  /** Amount held in escrow and released after verification (e.g. 90%). */
  balance: number;
  /** Gross order value. */
  total: number;
}

/**
 * Splits an order total into upfront vs. after-verification amounts.
 * Rounds to 2 decimal places (kobo-accurate display).
 */
export function getEscrowSplit(total: number): EscrowSplit {
  const upfront = round2((total * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100);
  const balance = round2(total - upfront);
  return { upfront, balance, total };
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// ── Entity shapes (mirror the DB tables in docs/MARKETPLACE.md §5.1) ────────────

export interface MarketplaceStall {
  id: string;
  owner_id: string;
  stall_type: StallType;
  farm_id: string | null;
  display_name: string;
  slug: string;
  tier: ProductTier;
  bio: string | null;
  state: string | null;
  lga: string | null;
  address: string | null;
  verification_status: StallVerificationStatus;
  organic_cert_ref: string | null;
  created_at: string;
  updated_at: string;
}

/** A selling price the producer has set for one Nigerian state. */
export interface ProductStatePrice {
  state: string;
  price: number;
}

export interface MarketplaceProduct {
  id: string;
  stall_id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string | null;
  tier: ProductTier;
  unit: string;
  price_per_unit: number;
  available_quantity: number;
  harvest_schedule: string | null;
  images: string[];
  status: MarketplaceProductStatus;
  /** Price the supplier proposed; waits for admin approval. */
  proposed_price: number | null;
  /** Agreed supplier price per unit (set by admin). Null until approved. */
  supplier_price: number | null;
  price_status: PriceStatus;
  price_note: string | null;
  /** Prices the producer set per state. Empty means a single base price. */
  state_prices?: ProductStatePrice[] | null;
  created_at: string;
  updated_at: string;
}

/** The usable per-state prices on a product (a state and a price above ₦0). */
export function getProductStatePrices(
  p: Pick<MarketplaceProduct, "state_prices">,
): ProductStatePrice[] {
  return (p.state_prices ?? []).filter(
    (row): row is ProductStatePrice => !!row && !!row.state && Number(row.price) > 0,
  );
}

/**
 * A product is on sale ONLY when it is active AND an admin has approved both
 * the supplier price and the marketplace price. This matches the database
 * rule in supabase/sql/marketplace_price_approval_fix.sql. Admins and stall
 * owners can read every product, so public pages must filter on this too.
 */
export function isProductOnSale(
  p: Pick<MarketplaceProduct, "status" | "price_status" | "supplier_price" | "price_per_unit">
): boolean {
  return (
    p.status === "active" &&
    p.price_status === "approved" &&
    p.supplier_price != null &&
    Number(p.price_per_unit) > 0
  );
}

export interface MarketplaceOrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  supplier_unit_price: number;
  supplier_line_total: number;
  /** State the buyer bought from (each state has its own price). */
  state: string | null;
}

export interface MarketplaceOrder {
  id: string;
  buyer_id: string;
  stall_id: string;
  ndc_id: string | null;
  order_number: string;
  status: MarketplaceOrderStatus;
  subtotal: number;
  delivery_fee: number;
  total: number;
  escrow_upfront: number;
  escrow_released: number;
  project_category: string | null;
  /** Checkout this order belongs to (one checkout = one order per vendor). */
  group_id: string | null;
  /** What the supplier receives (agreed supplier price x quantity). */
  supplier_total: number;
  /** When the vendor marked the goods as dropped (handed to the NDC). */
  dispatched_at: string | null;
  ndc_inspected_at: string | null;
  /** When the NDC entered the delivery fee. The balance is only payable after this. */
  delivery_fee_set_at: string | null;
  rejection_reason: string | null;
  replacement_status: ReplacementStatus | null;
  /** Deadline for the balance (48h after the NDC accepted the goods). */
  balance_due_at: string | null;
  balance_paid_at: string | null;
  balance_paid: number;
  /** Deposit lost to late payment or a cancelled dispute. */
  forfeited_amount: number;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface EscrowLedgerEntry {
  id: string;
  order_id: string;
  entry_type: EscrowEntryType;
  amount: number;
  balance_after: number | null;
  recipient_id: string | null;
  status: EscrowEntryStatus;
  reference_id: string | null;
  description: string | null;
  /** supplier, ndc, company, matrix, ecosystem, unallocated, buyer, escrow */
  bucket: string | null;
  created_at: string;
}

export interface NdcCentre {
  id: string;
  name: string;
  slug: string;
  operator_id: string | null;
  state: string | null;
  lga: string | null;
  address: string | null;
  capacity: number | null;
  status: NdcStatus;
  /** True for admin-created headquarters; members register under these. */
  is_headquarters?: boolean;
  /** The headquarters this centre belongs to (null for a headquarters itself). */
  headquarters_id?: string | null;
  created_at: string;
}

/** An application to register a new NDC under a headquarters. */
export interface NdcApplication {
  id: string;
  /** The applicant's login id — null until an admin approves a public application. */
  applicant_id: string | null;
  /** Full name typed by a public applicant (before an account exists). */
  applicant_name: string | null;
  /** Email typed by a public applicant — becomes their login email on approval. */
  applicant_email: string | null;
  headquarters_id: string;
  proposed_name: string;
  state: string | null;
  lga: string | null;
  address: string | null;
  capacity: number | null;
  phone: string | null;
  notes: string | null;
  status: NdcApplicationStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_centre_id: string | null;
  created_at: string;
  updated_at: string;
}

/** Admin review state of a supplier's proposed price. */
export type PriceStatus = "pending" | "approved" | "rejected";

/** What happens after the NDC rejects a delivery. */
export type ReplacementStatus = "awaiting_vendor" | "offered" | "accepted" | "declined" | "refused";

/** Categories the margin (marketplace price - supplier price) is split into. */
export type MarginBucket = "ndc" | "company" | "matrix" | "ecosystem";

export const MARGIN_BUCKET_LABELS: Record<MarginBucket, string> = {
  ndc: "NDC operator",
  company: "Company (GreenCard)",
  matrix: "5×7 Matrix",
  ecosystem: "Ecosystem",
};

/** Hours the buyer has to pay the balance after the NDC accepts the goods. */
export const MARKETPLACE_BALANCE_WINDOW_HOURS = 48;

export interface MarketplaceOrderEvent {
  id: string;
  order_id: string;
  event_type: string;
  message: string;
  amount: number | null;
  created_at: string;
}

/**
 * Amount the buyer must pay now: the balance (total minus the deposit), plus
 * whatever deposit was forfeited for late payment, plus the NDC's delivery fee.
 */
export function getBalanceDue(
  order: Pick<MarketplaceOrder, "total" | "escrow_upfront" | "forfeited_amount" | "delivery_fee">,
): number {
  return round2(
    Number(order.total) -
      Number(order.escrow_upfront) +
      Number(order.forfeited_amount || 0) +
      Number(order.delivery_fee || 0),
  );
}

/**
 * The balance can only be paid once the NDC has accepted the goods AND entered
 * the delivery fee. Until the fee is set the buyer's payment stays locked.
 */
export function isBalancePayable(
  order: Pick<MarketplaceOrder, "status" | "delivery_fee_set_at">,
): boolean {
  return order.status === "delivered" && order.delivery_fee_set_at != null;
}

/** Plain-language status for buyers, vendors and NDC operators. */
export function describeOrderStatus(
  order: Pick<MarketplaceOrder, "status" | "replacement_status">,
): string {
  switch (order.status) {
    case "pending":
      return "Awaiting deposit";
    case "paid":
      return order.replacement_status === "accepted" ? "Awaiting replacement delivery" : "Awaiting delivery to NDC";
    case "dispatched":
      return "Dropped by vendor – awaiting NDC check";
    case "delivered":
      return "Checked by NDC – balance due";
    case "disputed":
      return order.replacement_status === "offered" ? "Replacement offered" : "Rejected by NDC";
    case "completed":
      return "Paid – ready for collection";
    case "cancelled":
      return "Cancelled";
    default:
      return order.status;
  }
}
