import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { formatNaira } from "@shared/businessRules";
import { describeOrderStatus, type MarketplaceOrderStatus } from "@shared";
import type { MarketplaceOrderWithItems } from "@/store/useMarketplaceStore";

function statusClasses(status: MarketplaceOrderStatus): string {
  switch (status) {
    case "completed":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700";
    case "cancelled":
      return "border-red-500/40 bg-red-500/10 text-red-700";
    case "delivered":
      return "border-violet-500/40 bg-violet-500/10 text-violet-700";
    case "disputed":
      return "border-orange-500/40 bg-orange-500/10 text-orange-700";
    case "paid":
      return "border-sky-500/40 bg-sky-500/10 text-sky-700";
    default:
      return "border-amber-500/40 bg-amber-500/10 text-amber-700";
  }
}

export function OrderStatusBadge({ order }: { order: MarketplaceOrderWithItems }) {
  return (
    <Badge variant="outline" className={statusClasses(order.status)}>
      {describeOrderStatus(order)}
    </Badge>
  );
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Card shell shared by the buyer, vendor and NDC order lists. */
export function OrderCard({
  order,
  subtitle,
  children,
  showTimeline = true,
}: {
  order: MarketplaceOrderWithItems;
  subtitle?: ReactNode;
  children?: ReactNode;
  showTimeline?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-gray-900">{order.order_number}</p>
          {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
        </div>
        <OrderStatusBadge order={order} />
      </div>

      {order.items && order.items.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100 rounded-xl bg-gray-50 px-3 text-sm">
          {order.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-2">
              <span className="text-gray-700">
                {i.quantity} {i.unit ?? ""} × {i.product_name ?? "Product"}
              </span>
              <span className="font-medium text-gray-900">{formatNaira(i.line_total)}</span>
            </li>
          ))}
        </ul>
      )}

      {children && <div className="mt-3 space-y-3">{children}</div>}

      {(order.dispatched_at || order.ndc_inspected_at) && (
        <div className="mt-3 grid gap-2 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600 sm:grid-cols-2">
          {order.dispatched_at && (
            <p>
              <span className="text-gray-400">Dropped by vendor:</span>{" "}
              <span className="font-medium text-gray-800">{formatDateTime(order.dispatched_at)}</span>
            </p>
          )}
          {order.ndc_inspected_at && (
            <p>
              <span className="text-gray-400">Checked by NDC:</span>{" "}
              <span className="font-medium text-gray-800">{formatDateTime(order.ndc_inspected_at)}</span>
            </p>
          )}
        </div>
      )}

      {showTimeline && order.events && order.events.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer select-none font-medium text-gray-600">
            Order updates ({order.events.length})
          </summary>
          <ol className="mt-2 space-y-2 border-l-2 border-gray-100 pl-3">
            {order.events.map((e) => (
              <li key={e.id}>
                <p className="text-gray-800">{e.message}</p>
                <p className="text-xs text-gray-400">{formatDateTime(e.created_at)}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/** Small "label: value" row used for money summaries. */
export function MoneyRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-gray-500">{label}</span>
      <span className={strong ? "font-semibold text-gray-900" : "text-gray-700"}>{formatNaira(value)}</span>
    </div>
  );
}
