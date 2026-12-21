import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, MapPin, ShieldCheck, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import apiClient from "@/lib/apiClient";
import { payWithFlutterwave } from "@/lib/marketplacePayment";
import { showToast } from "@/components/ui/ToastComponent";
import {
  getCartTotal,
  groupCartByStall,
  useMarketplaceStore,
  cartLineKey,
} from "@/store/useMarketplaceStore";
import { formatNaira } from "@shared/businessRules";
import {
  MARKETPLACE_BALANCE_WINDOW_HOURS,
  MARKETPLACE_ESCROW_UPFRONT_PERCENT,
} from "@shared";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export default function MarketplaceCheckout() {
  const navigate = useNavigate();
  const { profile, session } = useAuth();
  const { cart, stalls, ndcCentres, browseLoaded, fetchBrowse, clearCart } = useMarketplaceStore();

  /** The pickup centre the buyer chose for each state in the cart. */
  const [ndcByState, setNdcByState] = useState<Record<string, string>>({});
  const [processing, setProcessing] = useState(false);
  /** Shown on the page (not only as a pop-up message) so it is never missed. */
  const [payError, setPayError] = useState<string | null>(null);
  const [ndcMissing, setNdcMissing] = useState(false);

  useEffect(() => {
    fetchBrowse();
  }, [fetchBrowse]);

  // Display only — the checkout RPC recomputes every amount server-side.
  const total = getCartTotal(cart);
  const deposit = (total * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100;
  const groups = groupCartByStall(cart);
  const stallName = (id: string) => stalls.find((s) => s.id === id)?.display_name ?? "Vendor";

  // One pickup centre per state: the products in this cart come from these states.
  const stateKeys = useMemo(
    () => Array.from(new Set(cart.map((c) => c.state || ""))),
    [cart],
  );
  /** Centres the buyer can choose from for a state (all centres when the row has no state). */
  const ndcsForState = (state: string) =>
    state ? ndcCentres.filter((c) => c.state === state) : ndcCentres;
  const chosenNdcId = (state: string) => ndcByState[state] ?? "";
  const allNdcChosen = stateKeys.length > 0 && stateKeys.every((s) => chosenNdcId(s));

  const handlePay = async () => {
    setPayError(null);
    if (!profile?.id) {
      setPayError("Please sign in to place an order.");
      return;
    }
    if (!allNdcChosen) {
      // The button is disabled without every centre; this is a safety net.
      setNdcMissing(true);
      document.getElementById("ndc-0")?.focus();
      return;
    }

    setProcessing(true);
    try {
      const res = await apiClient.marketplace.createCheckout({
        items: cart.map((c) => ({
          product_id: c.product.id,
          quantity: c.quantity,
          state: c.state,
          ndc_id: chosenNdcId(c.state || ""),
        })),
        // Group-level centre: the first chosen one (kept for the checkout group record).
        ndcId: chosenNdcId(stateKeys[0]),
      });
      if (!res.success || !res.group_id) {
        throw new Error(res.message || "Could not create your order.");
      }

      const outcome = await payWithFlutterwave({
        txRef: `MKT_G_${res.group_id}_${Date.now()}`,
        amount: Number(res.upfront_total),
        title: "Green Card Marketplace",
        description: `Deposit for ${res.group_number}`,
        customer: {
          email: profile?.email || session?.user?.email || "",
          phone: profile?.phone,
          name: profile?.full_name,
        },
      });

      if (outcome.status === "closed") {
        setPayError("You closed the payment window. Your order was not placed and you were not charged.");
        return;
      }
      if (outcome.status === "failed") {
        setPayError("Your payment was not successful. Please try again.");
        return;
      }

      const verify = await apiClient.marketplace.verifyPayment({
        kind: "deposit",
        groupId: res.group_id,
        reference: outcome.transactionId,
      });
      if (!verify.success) {
        throw new Error(verify.message || "We could not confirm your payment.");
      }

      const ndcNames = stateKeys
        .map((s) => ndcCentres.find((c) => c.id === chosenNdcId(s))?.name)
        .filter((n): n is string => !!n);
      const ndcLabel = ndcNames.length ? ndcNames.join(", ") : "your pickup centre";

      showToast({
        title: "Order placed",
        description:
          groups.length > 1
            ? `Deposit received. Your ${groups.length} vendors will now deliver to ${ndcLabel}.`
            : `Deposit received. The vendor will now deliver to ${ndcLabel}.`,
        variant: "success",
      });
      clearCart();
      navigate("/dashboard/marketplace/orders");
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Please try again, or contact support if you were charged.";
      setPayError(message);
      showToast({ title: "Checkout failed", description: message, variant: "error" });
    } finally {
      setProcessing(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">Checkout</h1>
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <ShoppingCart className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">Nothing to check out</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">Your cart is empty. Add products to continue.</p>
          <Button asChild className="mt-4 bg-emerald-600 hover:bg-emerald-700">
            <Link to="/marketplace">Browse marketplace</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">Checkout</h1>
          <p className="text-sm text-gray-500">
            Pay a {MARKETPLACE_ESCROW_UPFRONT_PERCENT}% deposit now. You pay the rest after the NDC has checked your goods.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Pickup centre (NDC)</CardTitle>
              <CardDescription>
                {stateKeys.length > 1
                  ? `You are ordering from ${stateKeys.length} states. Choose a pickup centre in each state — vendors deliver there and you collect from there.`
                  : "Vendors deliver here. The NDC checks quantity and quality before you pay the balance, and you collect from here."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {stateKeys.map((stateKey, index) => {
                const options = ndcsForState(stateKey);
                const value = chosenNdcId(stateKey);
                const selected = ndcCentres.find((c) => c.id === value);
                return (
                  <div key={stateKey || "__all"} className="space-y-1.5">
                    <Label htmlFor={`ndc-${index}`} className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                      {stateKey || "Any state"}
                      <span className="text-red-600">*</span>
                    </Label>
                    <select
                      id={`ndc-${index}`}
                      className={`${selectClass} ${ndcMissing && !value ? "border-red-500 ring-1 ring-red-500" : ""}`}
                      value={value}
                      disabled={!browseLoaded || options.length === 0}
                      onChange={(e) => {
                        setNdcByState((m) => ({ ...m, [stateKey]: e.target.value }));
                        setNdcMissing(false);
                        setPayError(null);
                      }}
                      aria-invalid={ndcMissing && !value}
                    >
                      <option value="">
                        {!browseLoaded
                          ? "Loading centres…"
                          : options.length === 0
                            ? "No pickup centres in this state yet"
                            : "Choose a centre…"}
                      </option>
                      {options.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.lga ? `, ${c.lga}` : ""}
                        </option>
                      ))}
                    </select>
                    {selected?.address && (
                      <p className="flex items-center gap-1.5 text-xs text-gray-500">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        {selected.address}
                      </p>
                    )}
                    {ndcMissing && !value && (
                      <p className="text-xs font-medium text-red-600">
                        Choose the pickup centre where you will collect.
                      </p>
                    )}
                    {browseLoaded && options.length === 0 && (
                      <p className="text-xs text-amber-700">
                        No pickup centre is open in {stateKey || "this state"} yet, so products from here
                        can't be ordered right now.
                      </p>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Items</CardTitle>
              {groups.length > 1 && (
                <CardDescription>
                  {groups.length} vendors — each delivers and is checked separately, but you pay one deposit.
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="space-y-5">
              {groups.map((g) => (
                <div key={g.stallId} className="space-y-2">
                  <div className="flex items-baseline justify-between">
                    <p className="text-sm font-semibold text-gray-700">From {stallName(g.stallId)}</p>
                    <span className="text-xs text-gray-500">{formatNaira(g.subtotal)}</span>
                  </div>
                  {g.items.map((item) => (
                    <div
                      key={cartLineKey(item.product.id, item.state)}
                      className="flex items-center justify-between gap-4 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{item.product.name}</p>
                        <p className="flex items-center gap-1 text-xs text-gray-500">
                          {item.quantity} {item.product.unit} × {formatNaira(item.unitPrice)}
                          {item.state ? (
                            <span className="inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3 text-emerald-600" />
                              {item.state}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <span className="font-semibold text-gray-900">
                        {formatNaira(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-1">
          <Card className="sticky top-4 rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Payment summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">Order total</span>
                <span className="font-semibold text-gray-900">{formatNaira(total)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-gray-100 pt-4 text-base">
                <span className="font-semibold text-gray-900">Pay now</span>
                <span className="font-bold text-emerald-700">{formatNaira(deposit)}</span>
              </div>

              <ul className="list-disc space-y-1 rounded-xl bg-amber-50 p-3 pl-7 text-xs text-amber-900">
                <li>
                  After the NDC accepts your goods you have {MARKETPLACE_BALANCE_WINDOW_HOURS} hours to pay the balance of{" "}
                  {formatNaira(total - deposit)}.
                </li>
                <li>If you pay late, 10% of your deposit is deducted each day. After 10 days the order is cancelled.</li>
                <li>The deposit is not refundable.</li>
              </ul>

              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-700"
                disabled={processing || !allNdcChosen}
                onClick={handlePay}
              >
                <Lock className="h-4 w-4" />
                {processing
                  ? "Processing..."
                  : !allNdcChosen
                    ? "Choose a pickup centre first"
                    : `Pay deposit ${formatNaira(deposit)}`}
              </Button>
              {!allNdcChosen && !processing && (
                <p className="text-center text-xs text-gray-500">
                  {stateKeys.length > 1
                    ? "Pick a pickup centre for each state on the left to continue."
                    : "Pick your NDC centre on the left to continue."}
                </p>
              )}
              {payError && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                  {payError}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
