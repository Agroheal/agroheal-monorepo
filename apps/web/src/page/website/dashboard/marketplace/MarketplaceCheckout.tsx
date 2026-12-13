import { useEffect, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import {
  getCartTotal,
  useMarketplaceStore,
} from "@/store/useMarketplaceStore";
import { formatNaira } from "@shared/businessRules";
import { MARKETPLACE_ESCROW_UPFRONT_PERCENT } from "@shared";
import { FLUTTERWAVE_KEYS } from "@/config/Index";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

async function ensureFlutterwaveScript(): Promise<boolean> {
  if (typeof window !== "undefined" && (window as any).FlutterwaveCheckout) {
    return true;
  }
  return new Promise((resolve) => {
    let script = document.getElementById(
      "flutterwave-script",
    ) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "flutterwave-script";
      script.src = "https://checkout.flutterwave.com/v3.js";
      script.async = true;
      document.body.appendChild(script);
    }
    let done = false;
    script.onload = () => {
      if (!done) {
        done = true;
        resolve(true);
      }
    };
    script.onerror = () => {
      if (!done) {
        done = true;
        resolve(false);
      }
    };
    const interval = setInterval(() => {
      if (typeof window !== "undefined" && (window as any).FlutterwaveCheckout) {
        clearInterval(interval);
        if (!done) {
          done = true;
          resolve(true);
        }
      }
    }, 100);
    setTimeout(() => {
      clearInterval(interval);
      if (!done) {
        done = true;
        resolve(
          Boolean(
            typeof window !== "undefined" && (window as any).FlutterwaveCheckout,
          ),
        );
      }
    }, 6000);
  });
}

export default function MarketplaceCheckout() {
  const navigate = useNavigate();
  const { profile, session } = useAuth();
  const { cart, ndcCentres, fetchBrowse, clearCart } = useMarketplaceStore();

  const [ndcId, setNdcId] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    fetchBrowse();
  }, [fetchBrowse]);

  const subtotal = getCartTotal(cart);
  const feeNum = Number(deliveryFee) || 0;
  const total = subtotal + feeNum;
  const upfront =
    (total * MARKETPLACE_ESCROW_UPFRONT_PERCENT) / 100;
  const balance = total - upfront;

  const stallId = cart[0]?.stallId;

  const handlePlaceOrder = async () => {
    if (!profile?.id) {
      showToast({
        title: "Sign in required",
        description: "Please sign in to place an order.",
        variant: "error",
      });
      return;
    }
    if (!cart.length || !stallId) {
      showToast({
        title: "Empty cart",
        description: "Add products before checking out.",
        variant: "warning",
      });
      return;
    }

    const uid: string = profile.id;
    const userEmail = profile?.email || session?.user?.email || "";

    setProcessing(true);
    try {
      if (!(window as any).FlutterwaveCheckout) {
        const loaded = await ensureFlutterwaveScript();
        if (!loaded || !(window as any).FlutterwaveCheckout) {
          throw new Error(
            "Payment script failed to load. Check your connection and try again.",
          );
        }
      }

      const res = await apiClient.marketplace.createOrder({
        buyerId: uid,
        stallId,
        items: cart.map((c) => ({
          product_id: c.product.id,
          quantity: c.quantity,
        })),
        ndcId: ndcId || null,
        deliveryFee: feeNum,
      });

      if (!res.success || !res.order_id) {
        throw new Error(res.message || "Could not create order.");
      }

      const orderId = res.order_id;
      const amount = Number(res.escrow_upfront ?? upfront);
      const txRef = `MKT_${orderId}_${Date.now()}`;
      const flwKey =
        (typeof FLUTTERWAVE_KEYS === "string" && FLUTTERWAVE_KEYS) ||
        import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY ||
        "";

      (window as any).FlutterwaveCheckout({
        public_key: flwKey,
        tx_ref: txRef,
        amount,
        currency: "NGN",
        payment_options: "card, banktransfer, ussd",
        customer: {
          email: userEmail,
          phone_number: profile?.phone ?? "",
          name: profile?.full_name ?? "",
        },
        customizations: {
          title: "Green Card Marketplace",
          description: `Order ${res.order_number ?? orderId}`,
        },
        onclose: () => {
          showToast({
            title: "Payment cancelled",
            description: "You closed the payment window.",
            variant: "warning",
          });
          setProcessing(false);
        },
        callback: async (response: any) => {
          const status = response?.status;
          if (status === "successful" || status === "completed") {
            try {
              const txId = response?.transaction_id ?? response?.id;
              const verify = await apiClient.marketplace.verifyUpfrontPayment({
                reference: String(txId),
                userId: uid,
                orderId,
              });
              if (!verify.success) {
                throw new Error(
                  verify.message || "Payment verification failed.",
                );
              }
              showToast({
                title: "Order placed",
                description: "Your 10% escrow deposit was received.",
                variant: "success",
              });
              clearCart();
              navigate("/dashboard/marketplace/orders");
            } catch (err: any) {
              showToast({
                title: "Verification failed",
                description: err?.message ?? "Please contact support.",
                variant: "error",
              });
            } finally {
              setProcessing(false);
            }
          } else {
            showToast({
              title: "Payment not completed",
              description: "Your payment was not successful.",
              variant: "warning",
            });
            setProcessing(false);
          }
        },
      });
    } catch (err: any) {
      showToast({
        title: "Checkout failed",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
      setProcessing(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">
          Checkout
        </h1>
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <ShoppingCart className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">
            Nothing to check out
          </h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">
            Your cart is empty. Add products to continue.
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
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            Checkout
          </h1>
          <p className="text-sm text-gray-500">
            Pay a 10% escrow deposit to place your bulk order.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">
                Distribution centre (optional)
              </CardTitle>
              <CardDescription>
                Select the NDC where you will receive your order.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ndc">NDC centre</Label>
                <select
                  id="ndc"
                  className={selectClass}
                  value={ndcId}
                  onChange={(e) => setNdcId(e.target.value)}
                >
                  <option value="">No centre selected</option>
                  {ndcCentres.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.state ? ` — ${c.state}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="delivery">Delivery fee (₦)</Label>
                <Input
                  id="delivery"
                  type="number"
                  min="0"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  placeholder="0"
                />
              </div>

              {ndcId && (
                <p className="flex items-center gap-1.5 text-xs text-gray-500">
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                  Your order will be dispatched to the selected centre.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {cart.map((item) => (
                <div
                  key={item.product.id}
                  className="flex items-center justify-between gap-4 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-900">
                      {item.product.name}
                    </p>
                    <p className="text-xs text-gray-500">
                      {item.quantity} ×{" "}
                      {formatNaira(item.product.price_per_unit)}
                    </p>
                  </div>
                  <span className="font-semibold text-gray-900">
                    {formatNaira(
                      item.product.price_per_unit * item.quantity,
                    )}
                  </span>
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
                <span className="text-gray-500">Subtotal</span>
                <span className="font-semibold text-gray-900">
                  {formatNaira(subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">Delivery fee</span>
                <span className="font-semibold text-gray-900">
                  {formatNaira(feeNum)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-gray-100 pt-4 text-sm">
                <span className="text-gray-500">Order total</span>
                <span className="font-semibold text-gray-900">
                  {formatNaira(total)}
                </span>
              </div>

              <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                Pay {formatNaira(upfront)} now (
                {MARKETPLACE_ESCROW_UPFRONT_PERCENT}%), balance{" "}
                {formatNaira(balance)} released after NDC verification.
              </div>

              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-700"
                disabled={processing}
                onClick={handlePlaceOrder}
              >
                <Lock className="h-4 w-4" />
                {processing
                  ? "Processing..."
                  : `Place Order & Pay ${formatNaira(upfront)}`}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
