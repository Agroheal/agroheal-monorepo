import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Package, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceOrderStatus } from "@shared";

const FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "paid", label: "Paid" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

function statusClasses(status: MarketplaceOrderStatus): string {
  switch (status) {
    case "completed":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700";
    case "cancelled":
      return "border-red-500/40 bg-red-500/10 text-red-700";
    case "paid":
    case "confirmed":
    case "dispatched":
    case "delivered":
      return "border-sky-500/40 bg-sky-500/10 text-sky-700";
    default:
      return "border-amber-500/40 bg-amber-500/10 text-amber-700";
  }
}

export default function MarketplaceOrders() {
  const { profile } = useAuth();
  const { buyerOrders, ordersLoading, fetchBuyerOrders } =
    useMarketplaceStore();

  const [filter, setFilter] = useState("all");
  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchBuyerOrders(userId);
  }, [userId, fetchBuyerOrders]);

  const orders = useMemo(
    () =>
      filter === "all"
        ? buyerOrders
        : buyerOrders.filter((o) => o.status === filter),
    [buyerOrders, filter],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <ShoppingBag className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            My Orders
          </h1>
          <p className="text-sm text-gray-500">
            Track your marketplace purchases and escrow status.
          </p>
        </div>
      </div>

      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList className="flex-wrap">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {ordersLoading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Package className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">No orders yet</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">
            Orders you place on the marketplace will appear here.
          </p>
          <Button asChild className="mt-4 bg-emerald-600 hover:bg-emerald-700">
            <Link to="/marketplace">Browse marketplace</Link>
          </Button>
        </div>
      ) : (
        <Card className="rounded-2xl border-gray-200">
          <CardHeader>
            <CardTitle className="text-base">
              {orders.length} order{orders.length === 1 ? "" : "s"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Stall</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Escrow</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {orders.map((o) => {
                    const released = Number(o.escrow_released) > 0;
                    return (
                      <tr key={o.id} className="hover:bg-gray-50/60">
                        <td className="px-4 py-3 font-medium text-gray-900">
                          {o.order_number}
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {o.stall?.display_name ?? "-"}
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {formatNaira(o.total)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col text-xs">
                            <span className="text-gray-500">
                              Upfront {formatNaira(o.escrow_upfront)}
                            </span>
                            <span
                              className={
                                released
                                  ? "font-medium text-emerald-700"
                                  : "font-medium text-amber-700"
                              }
                            >
                              {released
                                ? "Escrow released"
                                : "10% held"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant="outline"
                            className={statusClasses(o.status)}
                          >
                            {o.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-gray-500">
                          {new Date(o.created_at).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
