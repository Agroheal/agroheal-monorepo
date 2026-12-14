import { ImageOff, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MarketplaceTierBadge } from "@/components/marketplace/MarketplaceTierBadge";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceProduct, MarketplaceStall } from "@shared";
import { VISIBILITY_CLASSES, getProductVisibility } from "./stallHelpers";

function PriceLines({ product }: { product: MarketplaceProduct }) {
  if (product.supplier_price == null) {
    return (
      <span className="text-gray-700">
        You asked {formatNaira(product.proposed_price ?? 0)}
        <span className="text-gray-400"> / {product.unit}</span>
      </span>
    );
  }
  return (
    <div className="flex flex-col">
      <span className="text-gray-900">
        You get {formatNaira(product.supplier_price)}
        <span className="text-gray-400"> / {product.unit}</span>
      </span>
      <span className="text-xs text-gray-500">Buyers pay {formatNaira(product.price_per_unit)}</span>
      {product.price_status === "pending" && (
        <span className="text-xs text-amber-700">
          New price {formatNaira(product.proposed_price ?? 0)} awaiting approval
        </span>
      )}
      {product.price_status === "rejected" && (
        <span className="text-xs text-red-700">
          New price not approved{product.price_note ? `: ${product.price_note}` : ""}
        </span>
      )}
    </div>
  );
}

interface ProductListProps {
  stall: MarketplaceStall;
  products: MarketplaceProduct[];
  onEdit: (p: MarketplaceProduct) => void;
  onDelete: (p: MarketplaceProduct) => void;
}

export default function ProductList({ stall, products, onEdit, onDelete }: ProductListProps) {
  return (
    <ul className="space-y-3">
      {products.map((p) => {
        const vis = getProductVisibility(p, stall);
        const cover = p.images?.[0];
        return (
          <li
            key={p.id}
            className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-3 sm:flex-row sm:items-center"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                {cover ? (
                  <img src={cover} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-gray-400">
                    <ImageOff className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-gray-900">{p.name}</span>
                  <MarketplaceTierBadge tier={p.tier} />
                </div>
                <div className="text-sm">
                  <PriceLines product={p} />
                </div>
                <p className="text-xs text-gray-500">
                  In stock: {p.available_quantity} {p.unit}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-1 sm:w-64">
              <Badge variant="outline" className={`self-start ${VISIBILITY_CLASSES[vis.tone]}`}>
                {vis.label}
              </Badge>
              <p className="text-xs text-gray-500">{vis.reason}</p>
            </div>

            <div className="flex gap-1 sm:justify-end">
              <Button variant="outline" size="sm" onClick={() => onEdit(p)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onDelete(p)}
                className="text-red-600 hover:text-red-700"
                aria-label={`Delete ${p.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
