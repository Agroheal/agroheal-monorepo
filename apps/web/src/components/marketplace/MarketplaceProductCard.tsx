import { useState } from "react";
import { Link } from "react-router-dom";
import { Heart, MapPin, Minus, Plus, ShoppingCart } from "lucide-react";
import type { MarketplaceProduct } from "@shared";
import { getProductStatePrices } from "@shared";
import { formatNaira } from "@shared/businessRules";
import { MarketplaceTierBadge } from "./MarketplaceTierBadge";
import { useMarketplaceStore, cartLineKey } from "@/store/useMarketplaceStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MarketplaceProductCard({ product }: { product: MarketplaceProduct }) {
  const image = product.images?.[0];
  const [open, setOpen] = useState(false);

  const cart = useMarketplaceStore((s) => s.cart);
  const stall = useMarketplaceStore((s) => s.stalls.find((x) => x.id === product.stall_id));
  const addToCart = useMarketplaceStore((s) => s.addToCart);
  const updateCartQty = useMarketplaceStore((s) => s.updateCartQty);
  const removeFromCart = useMarketplaceStore((s) => s.removeFromCart);
  const wishlisted = useMarketplaceStore((s) => s.wishlist.some((p) => p.id === product.id));
  const toggleWishlist = useMarketplaceStore((s) => s.toggleWishlist);

  const stock = Math.floor(product.available_quantity ?? 0);
  const inStock = product.status === "active" && stock > 0;

  // The states this product is sold in. Falls back to the stall's state.
  const statePrices = getProductStatePrices(product);
  const rows = statePrices.length
    ? statePrices
    : [{ state: stall?.state ?? "Available", price: product.price_per_unit }];
  const lead = rows[0];

  const qtyFor = (state: string) =>
    cart.find((c) => cartLineKey(c.product.id, c.state) === cartLineKey(product.id, state))?.quantity ?? 0;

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
            <div className="absolute left-2 right-2 top-2 pr-9">
              <MarketplaceTierBadge
                tier={product.tier}
                className="gap-0.5 px-2 text-[10px] sm:gap-1 sm:px-2.5 sm:text-xs"
              />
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

      <div className="flex flex-1 flex-col p-3 sm:p-3.5">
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
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1 text-[11px] font-medium text-gray-500">
                <MapPin className="h-3 w-3 shrink-0 text-emerald-600" />
                <span className="truncate">{lead.state}</span>
              </p>
              <p className="mt-0.5 break-words text-sm font-bold text-emerald-700">
                {formatNaira(lead.price)}
                <span className="ml-1 text-[11px] font-normal text-gray-400">/ {product.unit}</span>
              </p>
            </div>
            <span className={cn("text-[11px] sm:shrink-0", inStock ? "text-gray-500" : "text-red-500")}>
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
            ) : (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 py-2 text-[13px] font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.98]"
              >
                <ShoppingCart className="h-4 w-4" />
                Purchase
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Buy pop-up: one row per state, each with its own counter. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="break-words">Buy {product.name}</DialogTitle>
            <DialogDescription>
              Choose how many {product.unit} you want from each state.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            {rows.map((row) => {
              const qty = qtyFor(row.state);
              const remaining = Math.max(stock - qty, 0);
              return (
                <div
                  key={row.state}
                  className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 text-sm font-semibold text-gray-900">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span className="truncate">{row.state}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {formatNaira(row.price)} / {product.unit}
                    </p>
                  </div>

                  {qty === 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => addToCart(product, 1, row.state, row.price)}
                      className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-700"
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add
                    </Button>
                  ) : (
                    <div className="flex shrink-0 items-center rounded-lg border border-emerald-600 bg-emerald-50 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          qty <= 1
                            ? removeFromCart(cartLineKey(product.id, row.state))
                            : updateCartQty(cartLineKey(product.id, row.state), qty - 1)
                        }
                        aria-label={`Reduce ${row.state} quantity`}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-emerald-700 shadow-sm transition hover:bg-emerald-100"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-8 text-center text-sm font-bold text-emerald-800">{qty}</span>
                      <button
                        type="button"
                        disabled={remaining <= 0}
                        onClick={() => addToCart(product, 1, row.state, row.price)}
                        aria-label={`Increase ${row.state} quantity`}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-emerald-700 shadow-sm transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <DialogFooter>
            <Button variant="outline" className="rounded-xl" onClick={() => setOpen(false)}>
              Keep shopping
            </Button>
            <Button asChild className="rounded-xl bg-emerald-600 hover:bg-emerald-700">
              <Link to="/marketplace/cart">View cart</Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
