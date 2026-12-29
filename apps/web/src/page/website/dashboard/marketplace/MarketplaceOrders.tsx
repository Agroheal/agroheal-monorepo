import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Package, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import apiClient from "@/lib/apiClient";
import { payWithFlutterwave } from "@/lib/marketplacePayment";
import { showToast } from "@/components/ui/ToastComponent";
import {
  useMarketplaceStore,
  type MarketplaceOrderWithItems,
} from "@/store/useMarketplaceStore";
import { OrderCard, MoneyRow, formatDateTime } from "@/components/marketplace/OrderDetails";
import { formatNaira } from "@shared/businessRules";
import { getBalanceDue, isBalancePayable } from "@shared";

// Grouped by what the buyer has to do, not by raw status.
const FILTERS: { value: string; label: string; match: (o: MarketplaceOrderWithItems) => boolean }[] = [
  { value: "all", label: "All", match: () => true },
  {
    value: "action",
    label: "Needs action",
    match: (o) => o.status === "delivered" || (o.status === "disputed" && o.replacement_status === "offered"),
  },
  { value: "progress", label: "In progress", match: (o) => o.status === "paid" || o.status === "dispatched" || o.status === "disputed" },
  { value: "completed", label: "Completed", match: (o) => o.status === "completed" },
  { value: "cancelled", label: "Cancelled", match: (o) => o.status === "cancelled" },
];

export default function MarketplaceOrders() {
  const { profile, session } = useAuth();
  const { buyerOrders, ordersLoading, fetchBuyerOrders } = useMarketplaceStore();

  const [filter, setFilter] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const userId = profile?.id;

  useEffect(() => {
    if (!userId) return;
    // Apply any late-payment deductions first so amounts shown are current.
    apiClient.marketplace
      .processOverdue()
      .catch(() => undefined)
      .finally(() => fetchBuyerOrders(userId));
  }, [userId, fetchBuyerOrders]);

  const orders = useMemo(() => {
    const f = FILTERS.find((x) => x.value === filter) ?? FILTERS[0];
    return buyerOrders.filter(f.match);
  }, [buyerOrders, filter]);

  const actionCount = buyerOrders.filter(FILTERS[1].match).length;

  const payBalance = async (order: MarketplaceOrderWithItems) => {
    if (!userId) return;
    setBusyId(order.id);
    try {
      const outcome = await payWithFlutterwave({
        txRef: `MKT_B_${order.id}_${Date.now()}`,
        amount: getBalanceDue(order),
        title: "Green Card Marketplace",
        description: `Balance for ${order.order_number}`,
        customer: {
          email: profile?.email || session?.user?.email || "",
          phone: profile?.phone,
          name: profile?.full_name,
        },
      });
      if (outcome.status !== "paid") {
        showToast({
          title: outcome.status === "closed" ? "Payment cancelled" : "Payment not completed",
          description: "Your balance has not been paid.",
          variant: "warning",
        });
        return;
      }
      const res = await apiClient.marketplace.verifyPayment({
        kind: "balance",
        orderId: order.id,
        reference: outcome.transactionId,
      });
      if (!res.success) throw new Error(res.message || "We could not confirm your payment.");
      showToast({
        title: "Balance paid",
        description: `Your goods are ready for collection at ${order.ndc?.name ?? "the NDC"}.`,
        variant: "success",
      });
    } catch (err: any) {
      showToast({
        title: "Payment problem",
        description: err?.message ?? "Please contact support if you were charged.",
        variant: "error",
      });
    } finally {
      setBusyId(null);
      fetchBuyerOrders(userId);
    }
  };

  const answerReplacement = async (order: MarketplaceOrderWithItems, accept: boolean) => {
    if (!userId) return;
    if (
      !accept &&
      !window.confirm("Decline the replacement? The order will be cancelled and your deposit is not refunded.")
    ) {
      return;
    }
    setBusyId(order.id);
    try {
      await apiClient.marketplace.buyerReplacement(order.id, accept);
      showToast({
        title: accept ? "Replacement accepted" : "Order cancelled",
        description: accept ? "The vendor will deliver new goods to the NDC." : "The order has been cancelled.",
        variant: "success",
      });
    } catch (err: any) {
      showToast({ title: "Could not save your answer", description: err?.message, variant: "error" });
    } finally {
      setBusyId(null);
      fetchBuyerOrders(userId);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <ShoppingBag className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">My Orders</h1>
          <p className="text-sm text-gray-500">Track your marketplace purchases, one order per vendor.</p>
        </div>
      </div>

      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList className="flex-wrap">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
              {f.value === "action" && actionCount > 0 ? ` (${actionCount})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {ordersLoading && buyerOrders.length === 0 ? (
        <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Package className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">No orders here</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">Orders you place on the marketplace will appear here.</p>
          <Button asChild className="mt-4 bg-emerald-600 hover:bg-emerald-700">
            <Link to="/marketplace">Browse marketplace</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const due = getBalanceDue(o);
            const busy = busyId === o.id;
            const late = o.balance_due_at ? new Date(o.balance_due_at).getTime() < Date.now() : false;
            return (
              <OrderCard
                key={o.id}
                order={o}
                subtitle={
                  <>
                    {o.stall?.display_name ?? "Vendor"} · pickup at {o.ndc?.name ?? "NDC"} · {formatDateTime(o.created_at)}
                  </>
                }
              >
                <div className="space-y-1">
                  <MoneyRow label="Order total" value={o.total} />
                  <MoneyRow label="Deposit paid" value={o.escrow_upfront} />
                  {Number(o.forfeited_amount) > 0 && (
                    <MoneyRow label="Deposit deducted" value={-Number(o.forfeited_amount)} />
                  )}
                  {Number(o.delivery_fee) > 0 && <MoneyRow label="Delivery fee" value={o.delivery_fee} />}
                  {o.status === "completed" && <MoneyRow label="Balance paid" value={o.balance_paid} />}
                </div>

                {o.status === "paid" && (
                  <p className="text-sm text-gray-600">
                    Waiting for the vendor to deliver to {o.ndc?.name ?? "the NDC"}. You will pay the balance after the
                    NDC checks the goods.
                  </p>
                )}

                {o.status === "delivered" && !isBalancePayable(o) && (
                  <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-600">
                    The NDC is checking your goods. Your remaining payment will unlock once the NDC has added the
                    delivery fee.
                  </p>
                )}

                {o.status === "delivered" && isBalancePayable(o) && (
                  <div className={`rounded-xl border p-3 text-sm ${late ? "border-red-200 bg-red-50" : "border-violet-200 bg-violet-50"}`}>
                    <p className={`font-semibold ${late ? "text-red-900" : "text-violet-900"}`}>
                      Complete your remaining payment
                    </p>
                    <div className="mt-2 space-y-1">
                      <MoneyRow label="Balance" value={Number(o.total) - Number(o.escrow_upfront)} />
                      <MoneyRow label="Delivery fee" value={Number(o.delivery_fee) || 0} />
                      {Number(o.forfeited_amount) > 0 && (
                        <MoneyRow label="Deposit deducted" value={-Number(o.forfeited_amount)} />
                      )}
                      <MoneyRow label="Amount to pay" value={due} strong />
                    </div>
                    <p className={`mt-2 ${late ? "text-red-800" : "text-violet-800"}`}>
                      {late
                        ? "Your deposit is being deducted daily until this is paid."
                        : `Pay by ${formatDateTime(o.balance_due_at)}.`}
                    </p>
                    <Button
                      size="sm"
                      className="mt-2 bg-emerald-600 hover:bg-emerald-700"
                      disabled={busy}
                      onClick={() => payBalance(o)}
                    >
                      {busy ? "Processing..." : `Pay ${formatNaira(due)}`}
                    </Button>
                  </div>
                )}

                {o.status === "disputed" && o.replacement_status === "awaiting_vendor" && (
                  <p className="rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
                    The NDC rejected the goods ({o.rejection_reason}). Waiting for the vendor to offer a replacement.
                  </p>
                )}

                {o.status === "disputed" && o.replacement_status === "offered" && (
                  <div className="rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
                    <p>
                      The NDC rejected the goods ({o.rejection_reason}). The vendor has offered a replacement. If you
                      decline, the order is cancelled and your deposit is not refunded.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700"
                        disabled={busy}
                        onClick={() => answerReplacement(o, true)}
                      >
                        Accept replacement
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600"
                        disabled={busy}
                        onClick={() => answerReplacement(o, false)}
                      >
                        Decline
                      </Button>
                    </div>
                  </div>
                )}

                {o.status === "completed" && (
                  <p className="text-sm text-emerald-700">Paid in full. Collect your goods at {o.ndc?.name ?? "the NDC"}.</p>
                )}

                {o.status === "cancelled" && o.cancel_reason && (
                  <p className="text-sm text-gray-500">Cancelled: {o.cancel_reason}.</p>
                )}
              </OrderCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
