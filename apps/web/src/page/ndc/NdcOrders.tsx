import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, MessageCircle, Package, Phone, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore, type MarketplaceOrderWithItems } from "@/store/useMarketplaceStore";
import { OrderCard, formatDateTime } from "@/components/marketplace/OrderDetails";
import { formatNaira } from "@shared/businessRules";
import { getBalanceDue, MARKETPLACE_BALANCE_WINDOW_HOURS } from "@shared";
import { useNdc } from "./NdcContext";

const FILTERS: { value: string; label: string; match: (o: MarketplaceOrderWithItems) => boolean }[] = [
  { value: "verify", label: "To verify", match: (o) => o.status === "paid" || o.status === "dispatched" },
  {
    value: "waiting",
    label: "Awaiting balance",
    match: (o) => o.status === "delivered" || o.status === "disputed",
  },
  { value: "collect", label: "Ready for collection", match: (o) => o.status === "completed" },
  { value: "all", label: "All", match: () => true },
];

/** wa.me link for a Nigerian phone number stored in any common format. */
function whatsappLink(phone: string | null): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^0-9]/g, "");
  if (digits.startsWith("0")) digits = "234" + digits.slice(1);
  return digits ? `https://wa.me/${digits}` : null;
}

/** Hours left until the balance deadline (negative when overdue). */
function hoursLeft(due: string | null): number | null {
  if (!due) return null;
  return Math.round((new Date(due).getTime() - Date.now()) / 3_600_000);
}

function BuyerPanel({ order }: { order: MarketplaceOrderWithItems }) {
  const b = order.buyer;
  if (!b) {
    return (
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
        Buyer details unavailable for this order.
      </p>
    );
  }
  const wa = whatsappLink(b.phone);
  const location = [b.lga, b.state].filter(Boolean).join(", ");
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Buyer / collector</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-gray-900">{b.full_name ?? "Unnamed member"}</p>
          <p className="text-xs text-gray-500">
            {b.member_id ? `ID ${b.member_id}` : ""}
            {b.member_id && location ? " · " : ""}
            {location}
          </p>
        </div>
        {b.phone && (
          <div className="flex items-center gap-1.5">
            <a
              href={`tel:${b.phone}`}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <Phone className="h-3.5 w-3.5" />
              {b.phone}
            </a>
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function NdcOrders() {
  const { profile } = useAuth();
  const { selectedCentre } = useNdc();
  const { ndcOrders, ordersLoading, fetchNdcOrders } = useMarketplaceStore();

  const [filter, setFilter] = useState("verify");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fees, setFees] = useState<Record<string, string>>({});
  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchNdcOrders(userId);
  }, [userId, fetchNdcOrders]);

  const centreOrders = useMemo(
    () => ndcOrders.filter((o) => o.ndc_id === selectedCentre?.id),
    [ndcOrders, selectedCentre],
  );

  const counts = useMemo(
    () => ({
      verify: centreOrders.filter(FILTERS[0].match).length,
      waiting: centreOrders.filter(FILTERS[1].match).length,
      collect: centreOrders.filter(FILTERS[2].match).length,
    }),
    [centreOrders],
  );

  const orders = useMemo(() => {
    const f = FILTERS.find((x) => x.value === filter) ?? FILTERS[0];
    return centreOrders.filter(f.match);
  }, [centreOrders, filter]);

  const verifyReceipt = async (order: MarketplaceOrderWithItems, accept: boolean) => {
    if (!userId) return;
    let note: string | undefined;
    let fee: number | undefined;
    if (accept) {
      const raw = (fees[order.id] ?? "").trim();
      const parsed = Number(raw);
      if (!raw || !Number.isFinite(parsed) || parsed < 0) {
        showToast({
          title: "Delivery fee required",
          description: "Enter the delivery fee before verifying the receipt.",
          variant: "warning",
        });
        return;
      }
      fee = parsed;
      if (
        !window.confirm(
          `Verify that ${order.order_number} arrived in the right quantity and quality, with a delivery fee of ${formatNaira(fee)}? The buyer will then be able to pay.`,
        )
      )
        return;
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
      await apiClient.marketplace.ndcInspect(order.id, accept, note, fee);
      showToast({
        title: accept ? "Receipt verified" : "Goods rejected",
        description: accept
          ? `The buyer has ${MARKETPLACE_BALANCE_WINDOW_HOURS} hours to pay the balance.`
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
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-gray-900">Orders</h1>
        <p className="text-sm text-gray-500">
          Deliveries routed to {selectedCentre?.name ?? "your centre"}. Verify each one, then release it once the
          balance is paid.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
          <p className="text-2xl font-bold leading-none">{counts.verify}</p>
          <p className="mt-1 text-xs font-medium">To verify</p>
        </div>
        <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3 text-violet-800">
          <p className="text-2xl font-bold leading-none">{counts.waiting}</p>
          <p className="mt-1 text-xs font-medium">Awaiting balance</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
          <p className="text-2xl font-bold leading-none">{counts.collect}</p>
          <p className="mt-1 text-xs font-medium">Ready for collection</p>
        </div>
      </div>

      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList className="flex-wrap">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
              {f.value === "verify" && counts.verify > 0 ? ` (${counts.verify})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {ordersLoading && centreOrders.length === 0 ? (
        <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Package className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">Nothing here</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">Orders routed to this centre will appear here.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const due = getBalanceDue(o);
            const left = hoursLeft(o.balance_due_at);
            const feeRaw = (fees[o.id] ?? "").trim();
            const feeNum = Number(feeRaw);
            const feeValid = feeRaw !== "" && Number.isFinite(feeNum) && feeNum >= 0;
            return (
              <OrderCard
                key={o.id}
                order={o}
                subtitle={<>From {o.stall?.display_name ?? "vendor"} · ordered {formatDateTime(o.created_at)}</>}
              >
                <BuyerPanel order={o} />

                {(o.status === "paid" || o.status === "dispatched") && (
                  <>
                    {o.status === "dispatched" && o.dispatched_at && (
                      <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                        Vendor marked these goods as dropped on {formatDateTime(o.dispatched_at)}. Check the
                        quantity and quality before verifying.
                      </p>
                    )}
                    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3">
                      <label htmlFor={`fee-${o.id}`} className="text-xs font-medium text-amber-800">
                        Delivery fee (added to the buyer's balance)
                      </label>
                      <Input
                        id={`fee-${o.id}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        placeholder="e.g. 1500"
                        value={fees[o.id] ?? ""}
                        onChange={(e) => setFees((prev) => ({ ...prev, [o.id]: e.target.value }))}
                        className="h-9 border-amber-200 bg-white text-sm"
                      />
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-amber-800">Buyer pays after verification</span>
                        <span className="font-semibold text-amber-900">
                          {formatNaira(due + (feeValid ? feeNum : 0))}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700"
                        disabled={busyId === o.id}
                        onClick={() => verifyReceipt(o, true)}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        VERIFY RECEIPT
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600"
                        disabled={busyId === o.id}
                        onClick={() => verifyReceipt(o, false)}
                      >
                        <XCircle className="h-4 w-4" />
                        Reject
                      </Button>
                    </div>
                  </>
                )}

                {o.status === "delivered" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm">
                      <span className="text-violet-800">Balance due before collection</span>
                      <span className="font-semibold text-violet-900">{formatNaira(due)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                      <Badge variant="outline" className="border-violet-500/40 bg-violet-500/10 text-violet-700">
                        Receipt verified
                      </Badge>
                      <span>
                        {left === null
                          ? `Waiting for the buyer to pay.`
                          : left > 0
                            ? `Buyer has ${left}h left to pay (due ${formatDateTime(o.balance_due_at)}).`
                            : "Balance overdue — do not release the goods."}
                      </span>
                    </div>
                  </div>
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
                  <p className="text-sm font-medium text-emerald-700">
                    Paid in full — release these goods to the buyer.
                  </p>
                )}
              </OrderCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
