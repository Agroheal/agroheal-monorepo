import { Link } from "react-router-dom";
import { Heart, MapPin, Minus, Plus, ShoppingCart } from "lucide-react";
import type { MarketplaceProduct } from "@shared";
import { formatNaira } from "@shared/businessRules";
import { MarketplaceTierBadge } from "./MarketplaceTierBadge";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { cn } from "@/lib/utils";

export function MarketplaceProductCard({ product }: { product: MarketplaceProduct }) {
  const image = product.images?.[0];

  const cart = useMarketplaceStore((s) => s.cart);
  const addToCart = useMarketplaceStore((s) => s.addToCart);
  const updateCartQty = useMarketplaceStore((s) => s.updateCartQty);
  const removeFromCart = useMarketplaceStore((s) => s.removeFromCart);
  const wishlisted = useMarketplaceStore((s) => s.wishlist.some((p) => p.id === product.id));
  const toggleWishlist = useMarketplaceStore((s) => s.toggleWishlist);

  const stock = Math.floor(product.available_quantity ?? 0);
  const inStock = product.status === "active" && stock > 0;
  const inCart = cart.find((c) => c.product.id === product.id)?.quantity ?? 0;
  const remaining = Math.max(stock - inCart, 0);

  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all hover:border-emerald-300 hover:shadow-md">
      <div className="relative">
        <Link to={`/marketplace/product/${product.slug}`} className="block">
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
        </Link>

        <button
          type="button"
          onClick={() => toggleWishlist(product)}
          aria-label={wishlisted ? "Remove from wishlist" : "Save to wishlist"}
          className={cn(
            "absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full border bg-white/90 shadow-sm backdrop-blur-xs transition",
            wishlisted
              ? "border-rose-200 text-rose-500"
              : "border-gray-200 text-gray-500 hover:text-rose-500",
          )}
        >
          <Heart className={cn("h-4 w-4", wishlisted && "fill-current")} />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <Link to={`/marketplace/product/${product.slug}`}>
          <h3 className="line-clamp-2 text-sm font-semibold text-gray-900 transition-colors hover:text-emerald-700">
            {product.name}
          </h3>
        </Link>
        {product.category && (
          <span className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
            {product.category}
          </span>
        )}

        <div className="mt-auto pt-3">
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
            <p className="min-w-0 break-words text-sm font-bold text-emerald-700">
              {formatNaira(product.price_per_unit)}
              <span className="ml-1 text-[11px] font-normal text-gray-400">/ {product.unit}</span>
            </p>
            <span className={cn("shrink-0 text-[11px]", inStock ? "text-gray-500" : "text-red-500")}>
              {inStock ? `${stock} ${product.unit} available` : "Out of stock"}
            </span>
          </div>

          <div className="mt-3">
            {!inStock ? (
              <button
                type="button"
                disabled
                className="flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 py-2 text-[13px] font-semibold text-gray-400"
              >
                Out of stock
              </button>
            ) : inCart === 0 ? (
              <button
                type="button"
                onClick={() => addToCart(product, 1)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 py-2 text-[13px] font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.98]"
              >
                <ShoppingCart className="h-4 w-4" />
                Add to cart
              </button>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-emerald-600 bg-emerald-50 p-1">
                <button
                  type="button"
                  onClick={() =>
                    inCart <= 1 ? removeFromCart(product.id) : updateCartQty(product.id, inCart - 1)
                  }
                  aria-label="Reduce quantity"
                  className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-emerald-700 shadow-sm transition hover:bg-emerald-100"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold text-emerald-800">{inCart}</span>
                <button
                  type="button"
                  onClick={() => addToCart(product, 1)}
                  disabled={remaining <= 0}
                  aria-label="Increase quantity"
                  className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-emerald-700 shadow-sm transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
