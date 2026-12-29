import { useEffect, useState } from "react";
import { ClipboardList, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { OrderCard, MoneyRow, formatDateTime } from "@/components/marketplace/OrderDetails";

/** Orders placed at the signed-in vendor's stall, with the vendor's actions. */
export default function StallOrdersCard({ stallId }: { stallId: string }) {
  const { stallOrders, ordersLoading, fetchStallOrders } = useMarketplaceStore();
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    fetchStallOrders(stallId);
  }, [stallId, fetchStallOrders]);

  const answerRejection = async (orderId: string, offer: boolean) => {
    if (
      !offer &&
      !window.confirm(
        "Refuse to replace the goods? The order will be cancelled and you will not be paid for it.",
      )
    ) {
      return;
    }
    setBusyId(orderId);
    try {
      await apiClient.marketplace.vendorReplacement(orderId, offer);
      showToast({
        title: offer ? "Replacement offered" : "Order cancelled",
        description: offer
          ? "The buyer will be asked to accept or decline the replacement."
          : "The order has been cancelled.",
        variant: "success",
      });
      await fetchStallOrders(stallId);
    } catch (err: any) {
      showToast({ title: "Could not save your answer", description: err?.message, variant: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const markDropped = async (orderId: string) => {
    if (
      !window.confirm(
        "Mark these goods as dropped? Confirm you have handed them to the NDC. This records the time and lets the NDC check them.",
      )
    ) {
      return;
    }
    setBusyId(orderId);
    try {
      await apiClient.marketplace.vendorDispatch(orderId);
      showToast({
        title: "Marked as dropped",
        description: "The NDC will now check the goods.",
        variant: "success",
      });
      await fetchStallOrders(stallId);
    } catch (err: any) {
      showToast({ title: "Could not mark as dropped", description: err?.message, variant: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="rounded-2xl border-gray-200">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="h-4 w-4 text-emerald-600" />
          Orders to deliver
        </CardTitle>
        <CardDescription>
          Deliver each paid order to the buyer's chosen NDC. You are paid into your
          AgroHeal wallet once the NDC has accepted the goods and the buyer has paid
          the balance.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {ordersLoading && stallOrders.length === 0 ? (
          <p className="text-sm text-gray-500">Loading orders…</p>
        ) : stallOrders.length === 0 ? (
          <p className="text-sm text-gray-500">No orders yet.</p>
        ) : (
          stallOrders.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              subtitle={
                <>
                  Deliver to <strong>{o.ndc?.name ?? "NDC"}</strong>
                  {o.ndc?.address ? ` · ${o.ndc.address}` : ""} · ordered{" "}
                  {formatDateTime(o.created_at)}
                </>
              }
            >
              <MoneyRow label="You receive" value={o.supplier_total} strong />
              <MoneyRow label="Buyer deposit received" value={o.escrow_upfront} />

              {o.status === "paid" && o.replacement_status == null && (
                <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-800">
                  The buyer has paid the 10% deposit (held until the balance is paid). Deliver the goods to{" "}
                  <strong>{o.ndc?.name ?? "the NDC"}</strong>.
                </p>
              )}

              {o.status === "paid" && (
                <Button
                  size="sm"
                  className="gap-2 bg-emerald-600 hover:bg-emerald-700"
                  disabled={busyId === o.id}
                  onClick={() => markDropped(o.id)}
                >
                  <PackageCheck className="h-4 w-4" />
                  Mark goods as dropped
                </Button>
              )}

              {o.status === "dispatched" && (
                <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-800">
                  You marked these goods as dropped. Awaiting the NDC to check them.
                </p>
              )}

              {o.status === "delivered" && (
                <p className="rounded-lg bg-violet-50 p-2 text-sm text-violet-800">
                  The NDC accepted your goods. You will be paid when the buyer pays the
                  balance (due {formatDateTime(o.balance_due_at)}).
                </p>
              )}

              {o.status === "disputed" && o.replacement_status === "awaiting_vendor" && (
                <div className="rounded-lg bg-orange-50 p-3 text-sm text-orange-900">
                  <p>
                    The NDC rejected the goods: <strong>{o.rejection_reason}</strong>. Will
                    you replace them?
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className="bg-emerald-600 hover:bg-emerald-700"
                      disabled={busyId === o.id}
                      onClick={() => answerRejection(o.id, true)}
                    >
                      Offer replacement
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600"
                      disabled={busyId === o.id}
                      onClick={() => answerRejection(o.id, false)}
                    >
                      Refuse
                    </Button>
                  </div>
                </div>
              )}

              {o.status === "disputed" && o.replacement_status === "offered" && (
                <p className="text-sm text-gray-600">Waiting for the buyer to accept your replacement.</p>
              )}

              {o.status === "paid" && o.replacement_status === "accepted" && (
                <p className="text-sm text-gray-600">
                  The buyer accepted your replacement. Deliver the new goods to the NDC.
                </p>
              )}
            </OrderCard>
          ))
        )}
      </CardContent>
    </Card>
  );
}
