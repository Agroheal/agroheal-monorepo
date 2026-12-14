import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Package, Warehouse, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore, type MarketplaceOrderWithItems } from "@/store/useMarketplaceStore";
import { OrderCard, formatDateTime } from "@/components/marketplace/OrderDetails";

const FILTERS: { value: string; label: string; match: (o: MarketplaceOrderWithItems) => boolean }[] = [
  { value: "inspect", label: "To inspect", match: (o) => o.status === "paid" },
  {
    value: "waiting",
    label: "Waiting on others",
    match: (o) => o.status === "delivered" || o.status === "disputed",
  },
  { value: "collect", label: "Ready for collection", match: (o) => o.status === "completed" },
  { value: "all", label: "All", match: () => true },
];

export default function NdcConsole() {
  const { profile } = useAuth();
  const { ndcOrders, ordersLoading, fetchNdcOrders } = useMarketplaceStore();

  const [filter, setFilter] = useState("inspect");
  const [busyId, setBusyId] = useState<string | null>(null);
  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchNdcOrders(userId);
  }, [userId, fetchNdcOrders]);

  const orders = useMemo(() => {
    const f = FILTERS.find((x) => x.value === filter) ?? FILTERS[0];
    return ndcOrders.filter(f.match);
  }, [ndcOrders, filter]);
  const toInspect = ndcOrders.filter(FILTERS[0].match).length;

  const inspect = async (order: MarketplaceOrderWithItems, accept: boolean) => {
    if (!userId) return;
    let note: string | undefined;
    if (accept) {
      if (!window.confirm(`Confirm that ${order.order_number} arrived in the right quantity and quality?`)) return;
    } else {
      const reason = window.prompt("What is wrong with the goods? (the vendor and buyer will see this)");
      if (reason === null) return;
      if (!reason.trim()) {
        showToast({ title: "Reason required", description: "Please describe the problem.", variant: "warning" });
        return;
      }
      note = reason.trim();
    }
    setBusyId(order.id);
    try {
      await apiClient.marketplace.ndcInspect(order.id, accept, note);
      showToast({
        title: accept ? "Goods accepted" : "Goods rejected",
        description: accept
          ? "The buyer now has 48 hours to pay the balance."
          : "The vendor will be asked to offer a replacement.",
        variant: "success",
      });
    } catch (err: any) {
      showToast({ title: "Could not save inspection", description: err?.message, variant: "error" });
    } finally {
      setBusyId(null);
      fetchNdcOrders(userId);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <Warehouse className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">NDC Console</h1>
          <p className="text-sm text-gray-500">
            Check the quantity and quality of each delivery to your centre, then accept or reject it.
          </p>
        </div>
      </div>

      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList className="flex-wrap">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
              {f.value === "inspect" && toInspect > 0 ? ` (${toInspect})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {ordersLoading && ndcOrders.length === 0 ? (
        <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Package className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">Nothing here</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">Orders routed to your centre will appear here.</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              subtitle={<>From {o.stall?.display_name ?? "vendor"} · ordered {formatDateTime(o.created_at)}</>}
            >
              {o.status === "paid" && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700"
                    disabled={busyId === o.id}
                    onClick={() => inspect(o, true)}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Accept – quantity &amp; quality OK
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-red-600"
                    disabled={busyId === o.id}
                    onClick={() => inspect(o, false)}
                  >
                    <XCircle className="h-4 w-4" />
                    Reject
                  </Button>
                </div>
              )}
              {o.status === "delivered" && (
                <p className="text-sm text-gray-600">
                  Accepted. Waiting for the buyer to pay (due {formatDateTime(o.balance_due_at)}). Do not release the
                  goods yet.
                </p>
              )}
              {o.status === "disputed" && (
                <p className="text-sm text-gray-600">
                  Rejected ({o.rejection_reason}).{" "}
                  {o.replacement_status === "offered"
                    ? "Waiting for the buyer to accept the replacement."
                    : "Waiting for the vendor to decide on a replacement."}
                </p>
              )}
              {o.status === "completed" && (
                <p className="text-sm font-medium text-emerald-700">Paid in full — the buyer can collect these goods.</p>
              )}
            </OrderCard>
          ))}
        </div>
      )}
    </div>
  );
}
