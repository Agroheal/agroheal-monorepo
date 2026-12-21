import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  MapPin,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getCartTotal,
  getCartCount,
  groupCartByStall,
  useMarketplaceStore,
  cartLineKey,
} from "@/store/useMarketplaceStore";
import { useAuth } from "@/hooks/useAuth";
import { formatNaira } from "@shared/businessRules";
import { MARKETPLACE_ESCROW_UPFRONT_PERCENT } from "@shared";

export default function MarketplaceCart() {
  const { cart, stalls, fetchBrowse, updateCartQty, removeFromCart } = useMarketplaceStore();
  const { session } = useAuth();

  useEffect(() => {
    fetchBrowse();
  }, [fetchBrowse]);

  const subtotal = getCartTotal(cart);
  const count = getCartCount(cart);
  const groups = groupCartByStall(cart);
  const stallName = (id: string) => stalls.find((s) => s.id === id)?.display_name ?? "Vendor";
  const deposit = (subtotal * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100;

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">
          Cart
        </h1>
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <ShoppingCart className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">
            Your cart is empty
          </h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">
            Browse the Green Card Marketplace to add fresh produce.
          </p>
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
          <ShoppingCart className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            Cart
          </h1>
          <p className="text-sm text-gray-500">
            {count} item{count === 1 ? "" : "s"} in your cart
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {groups.map((group) => (
          <section key={group.stallId} className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-gray-700">
                From {stallName(group.stallId)}
              </h2>
              <span className="text-xs text-gray-500">{formatNaira(group.subtotal)}</span>
            </div>
          {group.items.map((item) => {
            const lineKey = cartLineKey(item.product.id, item.state);
            const lineTotal = item.unitPrice * item.quantity;
            return (
              <Card
                key={lineKey}
                className="rounded-2xl border-gray-200"
              >
                <CardContent className="flex items-center gap-4 p-4">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-emerald-50">
                    {item.product.images?.[0] ? (
                      <img
                        src={item.product.images[0]}
                        alt={item.product.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-emerald-300">
                        <ShoppingCart className="h-6 w-6" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-gray-900">
                      {item.product.name}
                    </h3>
                    <p className="text-xs text-gray-500">
                      {formatNaira(item.unitPrice)} per {item.product.unit}
                    </p>
                    {item.state ? (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        <MapPin className="h-3 w-3" />
                        {item.state}
                      </span>
                    ) : null}

                    <div className="mt-2 flex items-center gap-3">
                      <div className="flex items-center rounded-lg border border-gray-200">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={item.quantity <= 1}
                          onClick={() =>
                            updateCartQty(
                              lineKey,
                              item.quantity - 1,
                            )
                          }
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="w-8 text-center text-sm font-medium">
                          {item.quantity}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={
                            item.product.available_quantity > 0 &&
                            item.quantity >= item.product.available_quantity
                          }
                          onClick={() =>
                            updateCartQty(
                              lineKey,
                              item.quantity + 1,
                            )
                          }
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-600 hover:text-red-700"
                        onClick={() => removeFromCart(lineKey)}
                      >
                        <Trash2 className="h-4 w-4" />
                        Remove
                      </Button>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold text-emerald-700">
                      {formatNaira(lineTotal)}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          </section>
          ))}
        </div>

        <div className="lg:col-span-1">
          <Card className="sticky top-4 rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Order summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">Subtotal</span>
                <span className="font-semibold text-gray-900">
                  {formatNaira(subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-gray-100 pt-4 text-base">
                <span className="font-semibold text-gray-900">Total</span>
                <span className="font-bold text-emerald-700">
                  {formatNaira(subtotal)}
                </span>
              </div>
              <div className="space-y-1 rounded-xl bg-emerald-50 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-emerald-900">Pay now ({MARKETPLACE_ESCROW_UPFRONT_PERCENT}% deposit)</span>
                  <span className="font-semibold text-emerald-900">{formatNaira(deposit)}</span>
                </div>
                <p className="text-xs text-emerald-800">
                  The rest is paid after the NDC has checked your goods.
                  {groups.length > 1 && ` Your ${groups.length} vendors deliver separately.`}
                </p>
              </div>
              <Button
                asChild
                className="w-full bg-emerald-600 hover:bg-emerald-700"
              >
                <Link to="/dashboard/marketplace/checkout">
                  {session ? "Proceed to Checkout" : "Sign in to checkout"}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              {!session && (
                <p className="text-center text-xs text-gray-500">
                  You need an AgroHeal account to place an order. New here?{" "}
                  <Link
                    to="/signup?redirect=%2Fdashboard%2Fmarketplace%2Fcheckout"
                    className="font-medium text-emerald-700 hover:underline"
                  >
                    Create a free account
                  </Link>
                  . Your cart is kept.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
