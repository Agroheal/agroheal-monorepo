import { useEffect, useState } from "react";
import { BadgeCheck, Loader2, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceProduct } from "@shared";

/**
 * Focused price-approval dialog. Full product details live in
 * ProductDetailDialog — this one only handles setting / rejecting prices.
 */
export default function PriceReviewDialog({
  product,
  stallName,
  onClose,
  onDone,
}: {
  product: MarketplaceProduct | null;
  stallName?: string;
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">
            Review price — {product?.name}
          </DialogTitle>
        </DialogHeader>

        <p className="text-[11px] text-muted-foreground -mt-1">
          {stallName ? `${stallName} · ` : ""}per {product?.unit}. Supplier proposed{" "}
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

        <div className="flex justify-end gap-2">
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
