import { Link } from "react-router-dom";
import { MapPin } from "lucide-react";
import type { MarketplaceProduct } from "@shared";
import { formatNaira } from "@shared/businessRules";
import { MarketplaceTierBadge } from "./MarketplaceTierBadge";

export function MarketplaceProductCard({
  product,
}: {
  product: MarketplaceProduct;
}) {
  const image = product.images?.[0];
  return (
    <Link
      to={`/marketplace/product/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all hover:border-emerald-300 hover:shadow-md"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-emerald-50">
        {image ? (
          <img
            src={image}
            alt={product.name}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-emerald-300">
            <MapPin className="h-8 w-8" />
          </div>
        )}
        <div className="absolute left-2 top-2">
          <MarketplaceTierBadge tier={product.tier} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        <h3 className="line-clamp-2 text-sm font-semibold text-gray-900 group-hover:text-emerald-700">
          {product.name}
        </h3>
        {product.category && (
          <span className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
            {product.category}
          </span>
        )}
        <div className="mt-auto flex items-end justify-between pt-3">
          <div>
            <p className="text-sm font-bold text-emerald-700">
              {formatNaira(product.price_per_unit)}
            </p>
            <p className="text-[11px] text-gray-400">per {product.unit}</p>
          </div>
          <span className="text-[11px] text-gray-500">
            {product.available_quantity} {product.unit} available
          </span>
        </div>
      </div>
    </Link>
  );
}
