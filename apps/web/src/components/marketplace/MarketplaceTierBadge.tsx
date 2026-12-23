import { Badge } from "@/components/ui/badge";
import { PRODUCT_TIER_LABELS, type ProductTier } from "@shared";
import { Leaf, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Displays the Green Card Organic / Green Card Verified classification.
 * Verified listings are never labelled "Organic".
 */
export function MarketplaceTierBadge({
  tier,
  className,
}: {
  tier: ProductTier;
  className?: string;
}) {
  const isOrganic = tier === "organic";
  return (
    <Badge
      variant="outline"
      className={cn(
        "max-w-full min-w-0 gap-1 border font-semibold",
        isOrganic
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
          : "border-sky-500/40 bg-sky-500/10 text-sky-700",
        className,
      )}
    >
      {isOrganic ? (
        <Leaf className="h-3 w-3 shrink-0" />
      ) : (
        <ShieldCheck className="h-3 w-3 shrink-0" />
      )}
      <span className="truncate">{PRODUCT_TIER_LABELS[tier]}</span>
    </Badge>
  );
}
