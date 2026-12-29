import { Phone, MapPin, Package, Images, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNaira } from "@shared/businessRules";
import { getProductStatePrices, PRODUCT_TIER_LABELS } from "@shared";
import type { MarketplaceProduct } from "@shared";
import type { StallDetail } from "@/pages/MarketplaceProductsPage";
import { cn } from "@/lib/utils";

/** Labelled read-only field — renders nothing if value is falsy. */
function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-xs text-foreground">{value}</span>
    </div>
  );
}

const statusBadgeClass: Record<string, string> = {
  active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  draft: "bg-muted text-muted-foreground border-border",
  out_of_stock: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  archived: "bg-destructive/10 text-destructive border-destructive/30",
};

const priceStatusBadgeClass: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  approved: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  rejected: "bg-destructive/10 text-destructive border-destructive/30",
};

/**
 * Read-only full product detail dialog shown when staff click "View" on a
 * product row. Contains all product and seller information but no edit actions.
 */
export default function ProductDetailDialog({
  product,
  stall,
  onClose,
}: {
  product: MarketplaceProduct | null;
  stall: StallDetail | null;
  onClose: () => void;
}) {
  const statePrices = product ? getProductStatePrices(product) : [];
  const imageCount = product?.images?.length ?? 0;

  return (
    <Dialog open={Boolean(product)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Package className="h-4 w-4 text-muted-foreground" />
            {product?.name ?? "Product details"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* ── Stall & seller ───────────────────────────────────────────── */}
          {stall && (
            <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                Stall &amp; Seller
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                <InfoRow label="Stall name" value={stall.display_name} />
                <InfoRow
                  label="Tier"
                  value={
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        stall.tier === "organic"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                          : "bg-blue-500/10 text-blue-400 border-blue-500/30",
                      )}
                    >
                      {PRODUCT_TIER_LABELS[stall.tier as "organic" | "verified"] ?? stall.tier}
                    </Badge>
                  }
                />
                <InfoRow label="Seller name" value={stall.seller_name} />
                <InfoRow
                  label="Phone"
                  value={
                    stall.seller_phone ? (
                      <span className="flex items-center gap-1 font-mono text-emerald-400">
                        <Phone className="h-3 w-3" />
                        {stall.seller_phone}
                      </span>
                    ) : null
                  }
                />
                {(stall.state || stall.lga || stall.address) && (
                  <div className="col-span-2">
                    <InfoRow
                      label="Location"
                      value={
                        <span className="flex items-start gap-1">
                          <MapPin className="h-3 w-3 mt-0.5 shrink-0 text-muted-foreground" />
                          {[stall.address, stall.lga, stall.state].filter(Boolean).join(", ")}
                        </span>
                      }
                    />
                  </div>
                )}
                <InfoRow
                  label="Verification"
                  value={
                    <span
                      className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                        stall.verification_status === "verified"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                          : stall.verification_status === "rejected"
                          ? "bg-destructive/10 text-destructive border-destructive/30"
                          : "bg-amber-500/10 text-amber-400 border-amber-500/30",
                      )}
                    >
                      {stall.verification_status}
                    </span>
                  }
                />
                {stall.bio && (
                  <div className="col-span-2">
                    <InfoRow label="Stall bio" value={stall.bio} />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ── Product details ──────────────────────────────────────────── */}
          {product && (
            <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                Product details
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                <InfoRow label="Category" value={product.category} />
                <InfoRow label="Unit" value={product.unit} />
                <InfoRow
                  label="Available quantity"
                  value={
                    <span className="font-mono">
                      {Number(product.available_quantity).toLocaleString()} {product.unit}
                    </span>
                  }
                />
                <InfoRow label="Harvest schedule" value={product.harvest_schedule} />
                <InfoRow
                  label="Photos"
                  value={
                    <span className="flex items-center gap-1">
                      <Images className="h-3 w-3 text-muted-foreground" />
                      {imageCount > 0
                        ? `${imageCount} photo${imageCount !== 1 ? "s" : ""}`
                        : <span className="italic text-muted-foreground">No photos uploaded</span>}
                    </span>
                  }
                />
                <InfoRow
                  label="Product status"
                  value={
                    <span
                      className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                        statusBadgeClass[product.status] ?? "bg-muted text-muted-foreground border-border",
                      )}
                    >
                      {product.status.replace(/_/g, " ")}
                    </span>
                  }
                />
                {product.description && (
                  <div className="col-span-2">
                    <InfoRow label="Description" value={product.description} />
                  </div>
                )}
              </div>

              {/* ── Per-state prices ─────────────────────────────────────── */}
              {statePrices.length > 0 && (
                <div className="pt-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">
                    Supplier prices by state
                  </p>
                  <div className="rounded border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-muted/40 text-left text-[10px] uppercase text-muted-foreground">
                          <th className="px-3 py-1.5 font-medium">State</th>
                          <th className="px-3 py-1.5 font-medium text-right">
                            Price / {product.unit}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {statePrices.map((row, i) => (
                          <tr
                            key={row.state}
                            className={cn(
                              "border-t border-border",
                              i % 2 === 0 ? "bg-background" : "bg-muted/10",
                            )}
                          >
                            <td className="px-3 py-1.5">{row.state}</td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {formatNaira(row.price)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ── Price summary ────────────────────────────────────────────── */}
          {product && (
            <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-2">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                Pricing
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                <InfoRow
                  label="Proposed price"
                  value={
                    product.proposed_price != null
                      ? <span className="font-mono">{formatNaira(Number(product.proposed_price))}</span>
                      : <span className="italic text-muted-foreground">None</span>
                  }
                />
                <InfoRow
                  label="Price status"
                  value={
                    <span
                      className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                        priceStatusBadgeClass[product.price_status] ?? "bg-muted text-muted-foreground border-border",
                      )}
                    >
                      {product.price_status}
                    </span>
                  }
                />
                {product.supplier_price != null && (
                  <InfoRow
                    label="Approved supplier price"
                    value={<span className="font-mono">{formatNaira(Number(product.supplier_price))}</span>}
                  />
                )}
                {product.price_per_unit > 0 && (
                  <InfoRow
                    label="Marketplace price"
                    value={<span className="font-mono">{formatNaira(Number(product.price_per_unit))}</span>}
                  />
                )}
                {product.price_note && (
                  <div className="col-span-2">
                    <InfoRow label="Price note" value={product.price_note} />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ── Photos preview ───────────────────────────────────────────── */}
          {product && imageCount > 0 && (
            <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-2">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                Photos
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {product.images.map((url, i) => (
                  <a
                    key={i}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group relative aspect-square overflow-hidden rounded-md border border-border bg-muted"
                  >
                    <img
                      src={url}
                      alt={`${product.name} photo ${i + 1}`}
                      className="h-full w-full object-cover transition-opacity group-hover:opacity-80"
                    />
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100">
                      <ExternalLink className="h-4 w-4 text-white drop-shadow" />
                    </span>
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="text-xs">
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
