import { useEffect, useState } from "react";
import { BadgeCheck, Loader2, XCircle, Phone, MapPin, Package, Images } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNaira } from "@shared/businessRules";
import { getProductStatePrices, PRODUCT_TIER_LABELS } from "@shared";
import type { MarketplaceProduct } from "@shared";
import type { StallDetail } from "@/pages/MarketplaceProductsPage";
import { cn } from "@/lib/utils";

/** A small labelled read-only field used in the product details panel. */
function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-xs text-foreground">{value}</span>
    </div>
  );
}

/**
 * Marketplace Staff / Admin dialog for reviewing and approving or rejecting a
 * supplier's proposed price. Shows the full product record — description,
 * category, per-state prices, quantity, harvest schedule, images count — plus
 * the stall location and seller contact details so staff have everything they
 * need without leaving the dialog.
 */
export default function PriceReviewDialog({
  product,
  stall,
  onClose,
  onDone,
}: {
  product: MarketplaceProduct | null;
  stall: StallDetail | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [supplierPrice, setSupplierPrice] = useState("");
  const [marketPrice, setMarketPrice] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!product) return;
    setSupplierPrice(String(product.proposed_price ?? product.supplier_price ?? ""));
    setMarketPrice(product.price_per_unit > 0 ? String(product.price_per_unit) : "");
    setNote(product.price_note ?? "");
    setError("");
  }, [product]);

  const sp = Number(supplierPrice) || 0;
  const mp = Number(marketPrice) || 0;
  const margin = mp - sp;
  const marginPct = mp > 0 ? (margin / mp) * 100 : 0;

  const statePrices = product ? getProductStatePrices(product) : [];
  const imageCount = product?.images?.length ?? 0;

  const submit = async (approve: boolean) => {
    if (!product) return;
    setError("");
    if (approve && (sp <= 0 || mp <= 0)) {
      setError("Enter both prices.");
      return;
    }
    if (approve && mp < sp) {
      setError("The marketplace price cannot be lower than the supplier price.");
      return;
    }
    if (!approve && !note.trim()) {
      setError("Tell the supplier why the price was not approved.");
      return;
    }
    setSaving(approve ? "approve" : "reject");
    try {
      const { data, error: err } = await supabase.rpc("marketplace_review_price", {
        p_product_id: product.id,
        p_approve: approve,
        p_supplier_price: approve ? sp : null,
        p_marketplace_price: approve ? mp : null,
        p_note: note.trim() || null,
      });
      if (err) throw err;
      if (!data?.success) throw new Error(data?.message || "Could not save.");
      await recordAuditEvent({
        action: approve ? "MARKETPLACE_PRICE_APPROVED" : "MARKETPLACE_PRICE_REJECTED",
        entity_type: "marketplace_products",
        entity_id: product.id,
        payload: {
          product_id: product.id,
          name: product.name,
          proposed_price: product.proposed_price,
          supplier_price: approve ? sp : null,
          marketplace_price: approve ? mp : null,
          note: note.trim() || null,
        },
      });
      onDone(
        approve
          ? `Price approved for "${product.name}": supplier ${formatNaira(sp)}, sells at ${formatNaira(mp)}.`
          : `Price for "${product.name}" sent back to the supplier.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={Boolean(product)} onOpenChange={(open) => !open && onClose()}>
      {/* wider dialog so the detail panel has room */}
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2">
            <Package className="h-4 w-4 text-muted-foreground" />
            Review price — {product?.name}
          </DialogTitle>
        </DialogHeader>

        {/* ── Product & seller detail panel ─────────────────────────────── */}
        <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">

          {/* Seller / stall block */}
          {stall && (
            <div className="space-y-2 pb-3 border-b border-border">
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
            </div>
          )}

          {/* Product details block */}
          {product && (
            <div className="space-y-2">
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
                    imageCount > 0 ? (
                      <span className="flex items-center gap-1">
                        <Images className="h-3 w-3 text-muted-foreground" />
                        {imageCount} photo{imageCount !== 1 ? "s" : ""}
                      </span>
                    ) : (
                      <span className="text-muted-foreground italic">No photos uploaded</span>
                    )
                  }
                />
                <InfoRow
                  label="Product status"
                  value={
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase bg-muted text-muted-foreground border-border">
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

              {/* Per-state prices table */}
              {statePrices.length > 0 && (
                <div className="pt-2">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">
                    Supplier proposed prices by state
                  </p>
                  <div className="rounded border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-muted/40 text-left text-[10px] uppercase text-muted-foreground">
                          <th className="px-3 py-1.5 font-medium">State</th>
                          <th className="px-3 py-1.5 font-medium text-right">Price / {product.unit}</th>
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
            </div>
          )}
        </div>

        {/* ── Price approval inputs ──────────────────────────────────────── */}
        <div className="space-y-3 pt-1">
          <p className="text-[11px] text-muted-foreground">
            Supplier proposed{" "}
            <span className="font-semibold text-foreground">
              {product?.proposed_price != null
                ? formatNaira(Number(product.proposed_price))
                : "no price"}
            </span>
            {product?.supplier_price != null && (
              <>
                {" "}(currently approved: supplier {formatNaira(Number(product.supplier_price))},
                sells at {formatNaira(Number(product.price_per_unit))})
              </>
            )}{" "}
            per {product?.unit}.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="pr-supplier" className="text-xs">Supplier price (₦)</Label>
              <Input
                id="pr-supplier"
                type="number"
                min="0"
                value={supplierPrice}
                onChange={(e) => setSupplierPrice(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pr-market" className="text-xs">Marketplace price (₦)</Label>
              <Input
                id="pr-market"
                type="number"
                min="0"
                value={marketPrice}
                onChange={(e) => setMarketPrice(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
            Margin per unit:{" "}
            <span className={margin < 0 ? "font-semibold text-destructive" : "font-semibold text-foreground"}>
              {formatNaira(margin)}
            </span>{" "}
            {mp > 0 && (
              <span className="text-muted-foreground">
                ({marginPct.toFixed(1)}% of the selling price)
              </span>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="pr-note" className="text-xs">
              Note to supplier (required when rejecting)
            </Label>
            <Textarea
              id="pr-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-[60px] text-xs"
            />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={saving !== null}
            onClick={() => submit(false)}
            className="gap-1.5 text-xs text-destructive"
          >
            {saving === "reject" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <XCircle className="h-3.5 w-3.5" />
            )}
            Reject
          </Button>
          <Button
            type="button"
            disabled={saving !== null}
            onClick={() => submit(true)}
            className="gap-1.5 text-xs"
          >
            {saving === "approve" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BadgeCheck className="h-3.5 w-3.5" />
            )}
            Approve price
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
