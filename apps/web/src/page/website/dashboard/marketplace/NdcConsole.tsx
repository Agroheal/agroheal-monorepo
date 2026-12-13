import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, ShieldCheck, Undo2, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { showToast } from "@/components/ui/ToastComponent";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceOrderStatus } from "@shared";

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

export default function NdcConsole() {
  const { profile, isAdmin, isSuperAdmin } = useAuth();
  const { ndcOrders, ordersLoading, fetchNdcOrders, releaseEscrow, refundEscrow } =
    useMarketplaceStore();

  const [busyId, setBusyId] = useState<string | null>(null);
  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchNdcOrders(userId);
  }, [userId, fetchNdcOrders]);

  const handleRelease = async (orderId: string) => {
    if (!userId) return;
    setBusyId(orderId);
    try {
      await releaseEscrow(orderId, userId);
      showToast({
        title: "Escrow released",
        description: "Delivery verified and funds released to the producer.",
        variant: "success",
      });
    } catch (err: any) {
      showToast({
        title: "Could not release escrow",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRefund = async (orderId: string) => {
    if (!userId) return;
    const reason = window.prompt("Reason for refund (optional)") ?? undefined;
    setBusyId(orderId);
    try {
      await refundEscrow(orderId, userId, reason);
      showToast({
        title: "Order refunded",
        description: "Funds returned to the buyer.",
        variant: "success",
      });
    } catch (err: any) {
      showToast({
        title: "Could not refund order",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <Warehouse className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            NDC Console
          </h1>
          <p className="text-sm text-gray-500">
            Verify deliveries and release escrow for your distribution centre.
          </p>
        </div>
      </div>

      {ordersLoading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
      ) : ndcOrders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Package className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">
            No orders to verify
          </h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">
            Orders routed to your distribution centre will appear here.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      ) : (
        <Card className="rounded-2xl border-gray-200">
          <CardHeader>
            <CardTitle className="text-base">
              {ndcOrders.length} order{ndcOrders.length === 1 ? "" : "s"} to
              verify
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Stall</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Escrow</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {ndcOrders.map((o) => {
                    const released = Number(o.escrow_released) > 0;
                    const settled =
                      o.status === "completed" || o.status === "cancelled";
                    const busy = busyId === o.id;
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
                            {released && (
                              <span className="font-medium text-emerald-700">
                                Released {formatNaira(o.escrow_released)}
                              </span>
                            )}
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
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700"
                              disabled={busy || settled}
                              onClick={() => handleRelease(o.id)}
                            >
                              <ShieldCheck className="h-4 w-4" />
                              Verify &amp; Release
                            </Button>
                            {(isAdmin || isSuperAdmin) && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-red-600 hover:text-red-700"
                                disabled={busy || o.status === "cancelled"}
                                onClick={() => handleRefund(o.id)}
                              >
                                <Undo2 className="h-4 w-4" />
                                Refund
                              </Button>
                            )}
                          </div>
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
