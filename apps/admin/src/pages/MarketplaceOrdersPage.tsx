import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Search,
  RefreshCw,
  FileSpreadsheet,
  ShoppingCart,
  Eye,
  CheckCircle2,
  Undo2,
  ShieldAlert,
  MessageCircle,
  Clock,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import MarginSettingsCard from "@/components/admin/MarginSettingsCard";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBanner } from "@/components/admin/StatusBanner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { exportToExcel, describeOrderStatus, getBalanceDue } from "@shared";
import { formatNaira } from "@shared/businessRules";
import type {
  EscrowLedgerEntry,
  MarketplaceOrder,
  MarketplaceOrderItem,
  MarketplaceOrderStatus,
} from "@shared";
import { cn } from "@/lib/utils";

const ORDER_STATUS_OPTIONS: { value: MarketplaceOrderStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "paid", label: "Awaiting delivery to NDC" },
  { value: "delivered", label: "Balance due" },
  { value: "disputed", label: "Rejected by NDC" },
  { value: "completed", label: "Paid – ready for collection" },
  { value: "cancelled", label: "Cancelled" },
  { value: "pending", label: "Deposit not yet paid" },
];

/** Nigerian number -> international digits for wa.me (e.g. 0803… -> 234803…). */
function toWhatsAppNumber(phone: string | null | undefined): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0") && digits.length === 11) return `234${digits.slice(1)}`;
  if (digits.length === 10) return `234${digits}`;
  return digits;
}

function balanceReminderText(order: MarketplaceOrder, buyerName: string | null | undefined): string {
  const due = getBalanceDue(order);
  const late = order.balance_due_at ? new Date(order.balance_due_at).getTime() < Date.now() : false;
  const deadline = order.balance_due_at
    ? new Date(order.balance_due_at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "";
  const lines = [
    `Hello ${buyerName || ""}`.trim() + ",",
    `Your AgroHeal marketplace order ${order.order_number} has been checked and accepted at the NDC.`,
  ];
  if (Number(order.forfeited_amount) > 0) {
    lines.push(`${formatNaira(Number(order.forfeited_amount))} of your deposit has been deducted for late payment.`);
  }
  lines.push(
    late
      ? `Please pay ${formatNaira(due)} now in My Orders. 10% of your deposit is deducted each day until it is paid; after 10 days the order is cancelled.`
      : `Please pay the balance of ${formatNaira(due)} in My Orders before ${deadline} to avoid deductions.`,
  );
  return lines.join("\n");
}

const statusBadgeClass: Record<MarketplaceOrderStatus, string> = {
  pending: "bg-muted text-muted-foreground border-border",
  paid: "bg-blue-500/10 text-blue-400 border-blue-500/30",
  confirmed: "bg-sky-500/10 text-sky-400 border-sky-500/30",
  dispatched: "bg-indigo-500/10 text-indigo-400 border-indigo-500/30",
  delivered: "bg-purple-500/10 text-purple-400 border-purple-500/30",
  completed: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  cancelled: "bg-destructive/10 text-destructive border-destructive/30",
  disputed: "bg-amber-500/10 text-amber-400 border-amber-500/30",
};

const escrowEntryClass: Record<string, string> = {
  HOLD: "bg-blue-500/10 text-blue-400 border-blue-500/30",
  RELEASE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  PAYOUT: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  FORFEIT: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  REFUND: "bg-destructive/10 text-destructive border-destructive/30",
};

interface BuyerInfo {
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

interface RpcResult {
  success: boolean;
  message?: string;
  status?: string;
  released?: number;
  refunded?: number;
}

function formatDate(value: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function MarketplaceOrdersPage() {
  const { profile, canManageMarketplace, canManageMarketplaceMoney } = useAdminAuth();
  // Cancelling orders and the margin split move money: admins only.
  const canManage = canManageMarketplaceMoney;
  // Recording an NDC check: admins and Marketplace Staff.
  const canInspect = canManageMarketplace;

  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [buyerMap, setBuyerMap] = useState<Record<string, BuyerInfo>>({});
  const [stallNameMap, setStallNameMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MarketplaceOrderStatus | "all">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [selectedOrder, setSelectedOrder] = useState<MarketplaceOrder | null>(null);
  const [ledger, setLedger] = useState<EscrowLedgerEntry[]>([]);
  const [items, setItems] = useState<MarketplaceOrderItem[]>([]);
  const [itemProductNames, setItemProductNames] = useState<Record<string, string>>({});
  const [detailLoading, setDetailLoading] = useState(false);

  const [refundOrder, setRefundOrder] = useState<MarketplaceOrder | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundToBuyer, setRefundToBuyer] = useState(false);
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [runningOverdue, setRunningOverdue] = useState(false);

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("marketplace_orders")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data || []) as MarketplaceOrder[];
      setOrders(rows);

      const buyerIds = Array.from(new Set(rows.map((o) => o.buyer_id).filter(Boolean)));
      const stallIds = Array.from(new Set(rows.map((o) => o.stall_id).filter(Boolean)));

      const bMap: Record<string, BuyerInfo> = {};
      if (buyerIds.length > 0) {
        const { data: buyers, error: buyerErr } = await supabase
          .from("profiles")
          .select("id, full_name, email, phone")
          .in("id", buyerIds);
        if (buyerErr) throw buyerErr;
        (buyers || []).forEach(
          (b: { id: string; full_name: string | null; email: string | null; phone: string | null }) => {
            bMap[b.id] = { full_name: b.full_name, email: b.email, phone: b.phone };
          },
        );
      }
      setBuyerMap(bMap);

      const sMap: Record<string, string> = {};
      if (stallIds.length > 0) {
        const { data: stalls, error: stallErr } = await supabase
          .from("marketplace_stalls")
          .select("id, display_name")
          .in("id", stallIds);
        if (stallErr) throw stallErr;
        (stalls || []).forEach((s: { id: string; display_name: string }) => {
          sMap[s.id] = s.display_name;
        });
      }
      setStallNameMap(sMap);
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load marketplace orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders.filter((o) => {
      const matchesStatus = statusFilter === "all" || o.status === statusFilter;
      const buyer = buyerMap[o.buyer_id];
      const matchesSearch =
        !term ||
        o.order_number?.toLowerCase().includes(term) ||
        buyer?.full_name?.toLowerCase().includes(term) ||
        buyer?.email?.toLowerCase().includes(term) ||
        stallNameMap[o.stall_id]?.toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [orders, search, statusFilter, buyerMap, stallNameMap]);

  const openOrderDetails = async (order: MarketplaceOrder) => {
    setSelectedOrder(order);
    setDetailLoading(true);
    setLedger([]);
    setItems([]);
    setItemProductNames({});
    try {
      const [ledgerRes, itemsRes] = await Promise.all([
        supabase
          .from("marketplace_escrow_ledger")
          .select("*")
          .eq("order_id", order.id)
          .order("created_at", { ascending: true }),
        supabase.from("marketplace_order_items").select("*").eq("order_id", order.id),
      ]);
      if (ledgerRes.error) throw ledgerRes.error;
      if (itemsRes.error) throw itemsRes.error;

      const ledgerRows = (ledgerRes.data || []) as EscrowLedgerEntry[];
      const itemRows = (itemsRes.data || []) as MarketplaceOrderItem[];
      setLedger(ledgerRows);
      setItems(itemRows);

      const productIds = Array.from(new Set(itemRows.map((it) => it.product_id).filter(Boolean)));
      if (productIds.length > 0) {
        const { data: prods, error: prodErr } = await supabase
          .from("marketplace_products")
          .select("id, name")
          .in("id", productIds);
        if (prodErr) throw prodErr;
        const map: Record<string, string> = {};
        (prods || []).forEach((p: { id: string; name: string }) => {
          map[p.id] = p.name;
        });
        setItemProductNames(map);
      }
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load order details.");
    } finally {
      setDetailLoading(false);
    }
  };

  // Admin acting as the NDC (e.g. a centre without an operator): accept the
  // delivery, which starts the buyer's 48-hour balance window.
  const handleAcceptAtNdc = async (order: MarketplaceOrder) => {
    if (!canInspect || !profile?.id) return;
    const feeRaw = window.prompt(
      `Delivery fee for ${order.order_number} (₦). This is added to the buyer's balance.`,
      String(Number(order.delivery_fee) || 0),
    );
    if (feeRaw === null) return;
    const fee = Number(feeRaw);
    if (!Number.isFinite(fee) || fee < 0) {
      flash(setErrorMessage, "Enter a valid delivery fee (0 or more).");
      return;
    }
    if (
      !window.confirm(
        `Mark ${order.order_number} as checked and accepted at the NDC with a delivery fee of ${formatNaira(fee)}? The buyer then has 48 hours to pay.`,
      )
    ) {
      return;
    }
    setBusyId(order.id);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("marketplace_ndc_inspect", {
        p_order_id: order.id,
        p_accept: true,
        p_note: "Accepted by admin",
        p_delivery_fee: fee,
      });
      if (error) throw error;
      const result = data as RpcResult | null;
      if (!result?.success) throw new Error(result?.message || "Could not accept the delivery.");

      await recordAuditEvent({
        action: "MARKETPLACE_ADMIN_NDC_ACCEPT",
        entity_type: "marketplace_orders",
        entity_id: order.id,
        payload: { order_id: order.id, order_number: order.order_number },
      });
      flash(setSuccessMessage, `${order.order_number} accepted. The buyer's 48-hour window has started.`);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Could not accept the delivery.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRunOverdue = async () => {
    setRunningOverdue(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("marketplace_process_overdue");
      if (error) throw error;
      const r = data as { expired_checkouts?: number; late_orders_checked?: number } | null;
      flash(
        setSuccessMessage,
        `Late-payment check done: ${r?.late_orders_checked ?? 0} late order(s) updated, ${r?.expired_checkouts ?? 0} unpaid checkout(s) expired.`,
      );
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Late-payment check failed.");
    } finally {
      setRunningOverdue(false);
    }
  };

  const handleWhatsApp = (order: MarketplaceOrder) => {
    const buyer = buyerMap[order.buyer_id];
    const number = toWhatsAppNumber(buyer?.phone);
    if (!number) {
      flash(setErrorMessage, "This buyer has no phone number on their profile.");
      return;
    }
    const text = encodeURIComponent(balanceReminderText(order, buyer?.full_name));
    window.open(`https://wa.me/${number}?text=${text}`, "_blank", "noopener,noreferrer");
  };

  const handleRefund = async () => {
    if (!refundOrder || !profile?.id) return;
    if (!canManage) {
      flash(setErrorMessage, "Only platform admins can cancel orders.");
      return;
    }
    if (!refundReason.trim()) {
      flash(setErrorMessage, "A reason is required.");
      return;
    }

    setSubmittingRefund(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("marketplace_admin_cancel", {
        p_order_id: refundOrder.id,
        p_reason: refundReason.trim(),
        p_refund: refundToBuyer,
      });
      if (error) throw error;

      const result = data as RpcResult | null;
      if (!result?.success) throw new Error(result?.message || "Could not cancel the order.");

      await recordAuditEvent({
        action: refundToBuyer ? "MARKETPLACE_CANCEL_REFUND" : "MARKETPLACE_CANCEL_FORFEIT",
        entity_type: "marketplace_orders",
        entity_id: refundOrder.id,
        payload: {
          order_id: refundOrder.id,
          order_number: refundOrder.order_number,
          reason: refundReason.trim(),
          refunded: result.refunded ?? null,
          status: result.status ?? null,
        },
      });

      flash(
        setSuccessMessage,
        refundToBuyer
          ? `${refundOrder.order_number} cancelled; ${formatNaira(Number(result.refunded) || 0)} refunded to the buyer's wallet.`
          : `${refundOrder.order_number} cancelled; the deposit went to the company.`,
      );
      setRefundOrder(null);
      setRefundReason("");
      setRefundToBuyer(false);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Could not cancel the order.");
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleExportExcel = () => {
    const dateStamp = new Date().toISOString().split("T")[0];
    const rows = filteredOrders.map((o, idx) => ({
      "S/N": idx + 1,
      "Order Number": o.order_number,
      Buyer: buyerMap[o.buyer_id]?.full_name || "—",
      "Buyer Email": buyerMap[o.buyer_id]?.email || "—",
      Stall: stallNameMap[o.stall_id] || "—",
      Total: o.total,
      "Supplier Total": o.supplier_total,
      Margin: Number(o.total) - Number(o.supplier_total),
      Deposit: o.escrow_upfront,
      "Deposit Forfeited": o.forfeited_amount,
      "Delivery Fee": o.delivery_fee,
      "Balance Due": o.status === "delivered" ? getBalanceDue(o) : "",
      "Balance Paid": o.balance_paid,
      Status: describeOrderStatus(o),
      Created: formatDate(o.created_at),
    }));

    exportToExcel({
      filename: `Marketplace_Orders_${dateStamp}.xlsx`,
      sheets: [{ sheetName: "Orders", data: rows }],
    });
    flash(setSuccessMessage, `Exported ${filteredOrders.length} orders to Excel.`);
  };

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-primary" />
            Marketplace Orders
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            One order per vendor. Deposits, NDC checks, balances, late-payment deductions and payouts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRunOverdue}
            disabled={runningOverdue}
            title="Apply late-payment deductions and expire unpaid checkouts now"
            className="gap-1.5 text-xs font-semibold"
          >
            <Clock className={cn("w-3.5 h-3.5", runningOverdue && "animate-spin")} />
            Run late-payment check
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="gap-1.5 text-xs font-semibold"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            disabled={filteredOrders.length === 0}
            className="gap-1.5 text-xs font-semibold border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export
          </Button>
        </div>
      </div>

      {canManage && <MarginSettingsCard />}

      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between p-3 rounded-xl bg-card border border-border">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search order number, buyer, stall..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-muted/40 border-border"
          />
        </div>

        <div className="w-full md:w-48">
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as MarketplaceOrderStatus | "all")}>
            <SelectTrigger className="h-8 text-xs bg-muted/40 border-border">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading marketplace orders...
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
          No marketplace orders match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-4 py-3 font-medium">Order</TableHead>
                <TableHead className="px-4 py-3 font-medium">Buyer</TableHead>
                <TableHead className="px-4 py-3 font-medium">Stall</TableHead>
                <TableHead className="px-4 py-3 font-medium">Total</TableHead>
                <TableHead className="px-4 py-3 font-medium">Deposit</TableHead>
                <TableHead className="px-4 py-3 font-medium">Balance</TableHead>
                <TableHead className="px-4 py-3 font-medium">Status</TableHead>
                <TableHead className="px-4 py-3 font-medium">Created</TableHead>
                <TableHead className="px-4 py-3 text-right font-medium">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredOrders.map((order) => {
                const buyer = buyerMap[order.buyer_id];
                const isBusy = busyId === order.id;
                return (
                  <TableRow key={order.id} className="hover:bg-muted/20">
                    <TableCell className="px-4 py-3 font-mono text-xs font-medium text-foreground">
                      {order.order_number}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="text-sm text-foreground">{buyer?.full_name || "—"}</div>
                      <div className="text-[11px] text-muted-foreground">{buyer?.email || "—"}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-foreground">
                      {stallNameMap[order.stall_id] || "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono text-xs text-foreground">
                      {formatNaira(Number(order.total) || 0)}
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono text-xs text-blue-400">
                      {formatNaira(Number(order.escrow_upfront) || 0)}
                      {Number(order.forfeited_amount) > 0 && (
                        <div className="text-[11px] text-amber-400">
                          −{formatNaira(Number(order.forfeited_amount))} forfeited
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono text-xs">
                      {order.status === "delivered" ? (
                        <>
                          <div className="text-foreground">{formatNaira(getBalanceDue(order))}</div>
                          <div
                            className={cn(
                              "flex items-center gap-1 text-[11px]",
                              order.balance_due_at && new Date(order.balance_due_at).getTime() < Date.now()
                                ? "text-destructive"
                                : "text-muted-foreground",
                            )}
                          >
                            <Clock className="w-3 h-3" />
                            {order.balance_due_at ? formatDate(order.balance_due_at) : "—"}
                          </div>
                        </>
                      ) : order.status === "completed" ? (
                        <span className="text-emerald-400">Paid {formatNaira(Number(order.balance_paid) || 0)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border",
                          statusBadgeClass[order.status] || "bg-muted text-muted-foreground border-border",
                        )}
                      >
                        {describeOrderStatus(order)}
                      </span>
                      {order.status === "disputed" && order.rejection_reason && (
                        <div className="mt-1 max-w-[180px] text-[11px] text-muted-foreground">{order.rejection_reason}</div>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(order.created_at)}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openOrderDetails(order)}
                          className="h-7 px-2 text-[11px] gap-1"
                        >
                          <Eye className="w-3 h-3" /> View
                        </Button>
                        {order.status === "paid" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canInspect || isBusy}
                            onClick={() => handleAcceptAtNdc(order)}
                            title="Accept the delivery on behalf of the NDC"
                            className="h-7 px-2 text-[11px] gap-1 border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                            Accept
                          </Button>
                        )}
                        {order.status === "delivered" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleWhatsApp(order)}
                            title="Send the buyer a balance reminder on WhatsApp"
                            className="h-7 px-2 text-[11px] gap-1 border-green-600/30 text-green-500 hover:bg-green-500/10"
                          >
                            <MessageCircle className="w-3 h-3" /> WhatsApp
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canManage || order.status === "completed" || order.status === "cancelled"}
                          onClick={() => {
                            setRefundOrder(order);
                            setRefundReason("");
                            setRefundToBuyer(false);
                          }}
                          className="h-7 px-2 text-[11px] gap-1 border-destructive/30 text-destructive hover:bg-destructive/10"
                        >
                          <Undo2 className="w-3 h-3" /> Cancel
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Showing <span className="font-semibold text-foreground">{filteredOrders.length}</span> of{" "}
        <span className="font-semibold text-foreground">{orders.length}</span> orders.
      </p>

      {/* Order detail dialog */}
      <Dialog open={Boolean(selectedOrder)} onOpenChange={(open) => !open && setSelectedOrder(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <ShoppingCart className="w-4 h-4 text-primary" />
              Order {selectedOrder?.order_number}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Escrow ledger and line items for this bulk order.
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading order details...
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Escrow Ledger
                </h4>
                {ledger.length === 0 ? (
                  <div className="rounded-lg border border-border bg-muted/20 py-6 text-center text-xs text-muted-foreground">
                    No escrow entries recorded for this order.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table>
                      <TableHeader className="bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <TableRow>
                          <TableHead className="px-3 py-2 font-medium">Type</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Amount</TableHead>
                          <TableHead className="px-3 py-2 font-medium">To</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Status</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Date</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ledger.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell className="px-3 py-2">
                              <span
                                className={cn(
                                  "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                                  escrowEntryClass[entry.entry_type] || "bg-muted text-muted-foreground border-border",
                                )}
                              >
                                {entry.entry_type}
                              </span>
                            </TableCell>
                            <TableCell className="px-3 py-2 font-mono text-xs text-foreground">
                              {formatNaira(Number(entry.amount) || 0)}
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs text-muted-foreground">
                              {entry.bucket || "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs text-foreground">{entry.status}</TableCell>
                            <TableCell className="px-3 py-2 text-xs text-muted-foreground">
                              {formatDate(entry.created_at)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Order Items
                </h4>
                {items.length === 0 ? (
                  <div className="rounded-lg border border-border bg-muted/20 py-6 text-center text-xs text-muted-foreground">
                    No line items recorded for this order.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table>
                      <TableHeader className="bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <TableRow>
                          <TableHead className="px-3 py-2 font-medium">Product</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Qty</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Unit Price</TableHead>
                          <TableHead className="px-3 py-2 font-medium">Line Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {items.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="px-3 py-2 text-xs text-foreground">
                              {itemProductNames[item.product_id] || "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2 font-mono text-xs text-foreground">
                              {Number(item.quantity) || 0}
                            </TableCell>
                            <TableCell className="px-3 py-2 font-mono text-xs text-muted-foreground">
                              {formatNaira(Number(item.unit_price) || 0)}
                            </TableCell>
                            <TableCell className="px-3 py-2 font-mono text-xs text-foreground">
                              {formatNaira(Number(item.line_total) || 0)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedOrder(null)} className="text-xs">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Refund dialog */}
      <Dialog
        open={Boolean(refundOrder)}
        onOpenChange={(open) => {
          if (!open) {
            setRefundOrder(null);
            setRefundReason("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-destructive" />
              Cancel Order
            </DialogTitle>
            <DialogDescription className="text-xs">
              Cancels order <span className="font-semibold text-foreground">{refundOrder?.order_number}</span> and
              returns its stock to the vendor. Under the normal rule the buyer's deposit goes to the company. This
              cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <Label htmlFor="refund-switch" className="text-xs font-semibold">
                Refund the deposit to the buyer instead
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Exception only (e.g. the vendor closed). Credits{" "}
                {refundOrder
                  ? formatNaira(Number(refundOrder.escrow_upfront) - Number(refundOrder.forfeited_amount || 0))
                  : ""}{" "}
                to the buyer's wallet.
              </p>
            </div>
            <Switch id="refund-switch" checked={refundToBuyer} onCheckedChange={setRefundToBuyer} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="refund-reason" className="text-xs">
              Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="refund-reason"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="e.g. Vendor stopped trading."
              className="text-xs min-h-[72px]"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRefundOrder(null);
                setRefundReason("");
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={submittingRefund}
              onClick={handleRefund}
              className="text-xs font-semibold gap-1.5"
            >
              {submittingRefund ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
              {refundToBuyer ? "Cancel & refund" : "Cancel order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
