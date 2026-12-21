import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Minus,
  PackageSearch,
  Plus,
  Store,
  Tag,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useMarketplaceStore, cartLineKey } from "@/store/useMarketplaceStore";
import { MarketplaceTierBadge } from "@/components/marketplace/MarketplaceTierBadge";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MarketplaceCartButton } from "@/components/marketplace/MarketplaceCartButton";
import { ExpandableText } from "@/components/marketplace/ExpandableText";
import { Input } from "@/components/ui/input";
import { formatNaira } from "@shared/businessRules";
import {
  MARKETPLACE_ESCROW_UPFRONT_PERCENT,
  getProductStatePrices,
  isProductOnSale,
  type MarketplaceProduct,
  type MarketplaceStall,
} from "@shared";

export default function MarketplaceProductDetail() {
  const { slug } = useParams<{ slug: string }>();
  const addToCart = useMarketplaceStore((s) => s.addToCart);
  const cart = useMarketplaceStore((s) => s.cart);
  const navigate = useNavigate();

  const [product, setProduct] = useState<MarketplaceProduct | null>(null);
  const [stall, setStall] = useState<MarketplaceStall | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [qtyText, setQtyText] = useState("1");
  /** State the buyer has chosen to buy from. */
  const [selectedState, setSelectedState] = useState<string | null>(null);
  /** Quantity in the cart right after "Join the Order" (shows the confirmation). */
  const [justAdded, setJustAdded] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  /** Quantity frozen when the confirm popup opens. */
  const [confirmQty, setConfirmQty] = useState<number | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!slug) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setProduct(null);
      setStall(null);
      setActiveImage(0);
      setQtyText("1");
      setSelectedState(null);
      setJustAdded(null);

      const { data: productRow } = await supabase
        .from("marketplace_products")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();

      if (!active) return;

      // Admins and the stall owner can read unapproved products, so check here
      // too: a product is not on sale until its prices are approved.
      if (!productRow || !isProductOnSale(productRow as MarketplaceProduct)) {
        setLoading(false);
        return;
      }

      const foundProduct = productRow as MarketplaceProduct;
      setProduct(foundProduct);

      const { data: stallRow } = await supabase
        .from("marketplace_stalls")
        .select("*")
        .eq("id", foundProduct.stall_id)
        .maybeSingle();

      if (!active) return;
      setStall((stallRow as MarketplaceStall) || null);
      setLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  const gallery = product?.images?.length ? product.images : [];

  // The states this product is sold in (falls back to the stall's state).
  const stateRows = product
    ? getProductStatePrices(product).length
      ? getProductStatePrices(product)
      : [{ state: stall?.state ?? "Available", price: product.price_per_unit }]
    : [];
  const activeState = selectedState ?? stateRows[0]?.state ?? "";
  const activeRow = stateRows.find((r) => r.state === activeState) ?? stateRows[0];
  const unitPrice = activeRow?.price ?? product?.price_per_unit ?? 0;

  const inStock = !!product && product.status === "active" && product.available_quantity > 0;
  const stock = product ? Math.floor(product.available_quantity) : 0;
  const inCart = product
    ? cart.find((c) => cartLineKey(c.product.id, c.state) === cartLineKey(product.id, activeState))
        ?.quantity ?? 0
    : 0;
  // How many more this buyer can still add (stock minus what is already in the cart).
  const remaining = Math.max(stock - inCart, 0);
  const canAdd = inStock && remaining > 0;

  const clampQty = (value: number) => {
    const next = Math.max(1, Math.floor(Number.isFinite(value) ? value : 1));
    return remaining > 0 ? Math.min(next, remaining) : 1;
  };

  // The box keeps what the buyer types (so they can clear it and type "5");
  // the real quantity is the cleaned-up number.
  const quantity = clampQty(Number.parseInt(qtyText, 10));
  const setQuantity = (n: number) => setQtyText(String(clampQty(n)));

  const lineTotal = product ? quantity * unitPrice : 0;
  const depositNow = (lineTotal * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100;

  // Step 1: "Join the Order" opens the confirm popup with the summary.
  const openConfirm = () => {
    if (!product || !canAdd) return;
    setConfirmQty(quantity);
    setJustAdded(null);
    setDialogOpen(true);
  };

  // Step 2: buyer confirms -> add to cart and show the success step.
  const confirmAdd = () => {
    if (!product || confirmQty == null) return;
    const nowInCart = addToCart(product, confirmQty, activeState, unitPrice);
    setJustAdded(nowInCart);
    setQtyText("1");
  };

  const confirmTotal = product && confirmQty ? confirmQty * unitPrice : 0;
  const confirmDeposit = (confirmTotal * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-400">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
          <MarketplaceEmptyState
            icon={PackageSearch}
            title="Product not found"
            description="This listing may have been removed or is no longer available."
            action={
              <Button asChild className="rounded-xl">
                <Link to="/marketplace">Back to marketplace</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-emerald-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to marketplace
          </Link>
          <MarketplaceCartButton />
        </div>

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Gallery */}
          <div className="min-w-0">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-gray-200 bg-emerald-50">
              {gallery.length > 0 ? (
                <img
                  src={gallery[activeImage]}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-emerald-300">
                  <MapPin className="h-10 w-10" />
                </div>
              )}

              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={() =>
                      setActiveImage((i) => (i - 1 + gallery.length) % gallery.length)
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-gray-700 shadow-sm transition hover:bg-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={() => setActiveImage((i) => (i + 1) % gallery.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-gray-700 shadow-sm transition hover:bg-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {gallery.map((image, index) => (
                  <button
                    key={`${image}-${index}`}
                    type="button"
                    onClick={() => setActiveImage(index)}
                    className={`h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl border-2 transition ${
                      index === activeImage
                        ? "border-emerald-500"
                        : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={image}
                      alt={`${product.name} ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details */}
          <div className="flex min-w-0 flex-col">
            <MarketplaceTierBadge tier={product.tier} className="w-fit" />

            <h1 className="mt-3 break-words text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
              {product.name}
            </h1>

            {product.category && (
              <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">
                <Tag className="h-3.5 w-3.5" />
                {product.category}
              </span>
            )}

            <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <p className="break-words text-2xl font-bold text-emerald-700 sm:text-3xl">
                    {formatNaira(unitPrice)}
                  </p>
                  <p className="text-xs text-gray-400">per {product.unit}</p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    inStock ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"
                  }`}
                >
                  {inStock ? `${stock} ${product.unit} available` : "Out of stock"}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4">
                <span className="flex items-center gap-1.5 text-sm text-gray-600">
                  <MapPin className="h-4 w-4 text-emerald-500" />
                  State
                </span>
                {stateRows.length > 1 ? (
                  <select
                    value={activeState}
                    onChange={(e) => setSelectedState(e.target.value)}
                    aria-label="Choose state"
                    className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 outline-none focus:border-emerald-600"
                  >
                    {stateRows.map((r) => (
                      <option key={r.state} value={r.state}>
                        {r.state} — {formatNaira(r.price)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm font-medium text-gray-800">{activeState}</span>
                )}
              </div>

              {product.harvest_schedule && (
                <div className="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4 text-sm text-gray-600">
                  <CalendarDays className="h-4 w-4 text-emerald-500" />
                  <span>
                    Harvest schedule:{" "}
                    <span className="font-medium text-gray-800">
                      {product.harvest_schedule}
                    </span>
                  </span>
                </div>
              )}

              {inCart > 0 && (
                <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  You already have {inCart} {product.unit} of this in your cart.
                </p>
              )}

              {canAdd ? (
                <div className="mt-5 space-y-4 border-t border-gray-100 pt-4">
                  {/* Quantity counter */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label htmlFor="mp-qty" className="text-sm font-medium text-gray-700">
                      How many {product.unit}?
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Decrease quantity"
                        disabled={quantity <= 1}
                        onClick={() => setQuantity(quantity - 1)}
                        className="h-10 w-10 rounded-xl"
                      >
                        <Minus className="h-4 w-4" />
                      </Button>
                      <Input
                        id="mp-qty"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={qtyText}
                        onChange={(e) => setQtyText(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        onBlur={() => setQtyText(String(quantity))}
                        className="h-10 w-16 rounded-xl text-center text-base"
                        aria-describedby="mp-qty-help"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Increase quantity"
                        disabled={quantity >= remaining}
                        onClick={() => setQuantity(quantity + 1)}
                        className="h-10 w-10 rounded-xl"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <p id="mp-qty-help" className="-mt-2 text-xs text-gray-500">
                    You can add up to {remaining} {product.unit}
                    {inCart > 0 ? " more" : ""}.
                  </p>

                  {/* What it costs */}
                  <dl className="space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-gray-600">
                        Total ({quantity} × {formatNaira(unitPrice)})
                      </dt>
                      <dd className="font-semibold text-gray-900">{formatNaira(lineTotal)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-gray-600">Pay now ({MARKETPLACE_ESCROW_UPFRONT_PERCENT}% deposit)</dt>
                      <dd className="font-semibold text-emerald-700">{formatNaira(depositNow)}</dd>
                    </div>
                    <p className="pt-1 text-xs text-gray-500">
                      The rest is paid within 48 hours after the pickup centre (NDC) has checked your goods.
                    </p>
                  </dl>

                  <Button
                    onClick={openConfirm}
                    className="h-11 w-full rounded-xl bg-emerald-600 text-base font-semibold hover:bg-emerald-700"
                  >
                    <ShoppingCart className="h-4 w-4" />
                    Join the Order
                  </Button>
                </div>
              ) : (
                <p className="mt-5 border-t border-gray-100 pt-4 text-sm text-gray-600">
                  {inStock
                    ? "You already have all the available stock of this product in your cart."
                    : "This product is out of stock right now."}
                </p>
              )}

            </div>

            {/* Confirm popup: step 1 = confirm, step 2 = added */}
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogContent>
                {justAdded === null ? (
                  <>
                    <DialogHeader>
                      <DialogTitle>Add this to your order?</DialogTitle>
                      <DialogDescription>Please check the details before you continue.</DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center gap-3 rounded-xl border border-gray-100 p-3">
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-emerald-50">
                        {gallery[0] && (
                          <img src={gallery[0]} alt={product.name} className="h-full w-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="break-words font-medium text-gray-900">{product.name}</p>
                        <p className="text-sm text-gray-500">
                          {confirmQty} {product.unit} × {formatNaira(unitPrice)}
                          {activeState ? ` · ${activeState}` : ""}
                        </p>
                        {stall && <p className="text-xs text-gray-400">From {stall.display_name}</p>}
                      </div>
                    </div>
                    <dl className="space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Total</dt>
                        <dd className="font-semibold text-gray-900">{formatNaira(confirmTotal)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Pay at checkout ({MARKETPLACE_ESCROW_UPFRONT_PERCENT}% deposit)</dt>
                        <dd className="font-semibold text-emerald-700">{formatNaira(confirmDeposit)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Pay later (balance)</dt>
                        <dd className="text-gray-900">{formatNaira(confirmTotal - confirmDeposit)}</dd>
                      </div>
                      <p className="pt-1 text-xs text-gray-500">
                        Nothing is charged yet. You pay the deposit at checkout; the balance is due within
                        48 hours after the pickup centre (NDC) has checked your goods.
                      </p>
                    </dl>
                    <DialogFooter>
                      <Button variant="outline" className="rounded-xl" onClick={() => setDialogOpen(false)}>
                        Cancel
                      </Button>
                      <Button className="rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={confirmAdd}>
                        Yes, add to cart
                      </Button>
                    </DialogFooter>
                  </>
                ) : (
                  <>
                    <DialogHeader>
                      <DialogTitle className="flex items-center gap-2 text-emerald-800">
                        <CheckCircle2 className="h-5 w-5" /> Added to your cart
                      </DialogTitle>
                      <DialogDescription>
                        You now have {justAdded} {product.unit} of {product.name} in your cart.
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="outline" className="rounded-xl" onClick={() => setDialogOpen(false)}>
                        Keep shopping
                      </Button>
                      <Button
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700"
                        onClick={() => navigate("/marketplace/cart")}
                      >
                        View cart & checkout
                      </Button>
                    </DialogFooter>
                    <p className="text-center text-xs text-gray-500">
                      You can view your cart without an account. You sign in at checkout.
                    </p>
                  </>
                )}
              </DialogContent>
            </Dialog>

            {product.description && (
              <div className="mt-6">
                <h2 className="text-sm font-semibold text-gray-900">
                  About this produce
                </h2>
                <ExpandableText text={product.description} className="mt-2" />
              </div>
            )}

            {stall && (
              <Link
                to={`/marketplace/stall/${stall.slug}`}
                className="mt-6 flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Store className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {stall.display_name}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-gray-400">
                    <MapPin className="h-3 w-3" />
                    {[stall.lga, stall.state].filter(Boolean).join(", ") ||
                      "Nigeria"}
                  </p>
                </div>
                <ChevronRight className="ml-auto h-4 w-4 text-gray-400" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
