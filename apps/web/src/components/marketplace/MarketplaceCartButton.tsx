import { Link } from "react-router-dom";
import { ShoppingCart } from "lucide-react";
import { useMarketplaceStore, getCartCount } from "@/store/useMarketplaceStore";
import { cn } from "@/lib/utils";

/** "Cart (n)" link to the public cart. Anyone can open the cart; signing in is
 * only needed at checkout. */
export function MarketplaceCartButton({ className }: { className?: string }) {
  const cart = useMarketplaceStore((s) => s.cart);
  const units = getCartCount(cart);

  return (
    <Link
      to="/marketplace/cart"
      className={cn(
        "inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:border-emerald-300 hover:text-emerald-700 lg:px-3",
        className,
      )}
      aria-label={`Cart, ${units} item${units === 1 ? "" : "s"}`}
      title={units ? `${units} item${units === 1 ? "" : "s"} in your cart` : "Your cart is empty"}
    >
      <ShoppingCart className="h-4 w-4" />
      <span className="hidden lg:inline">Cart</span>
      {units > 0 && (
        <span className="rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
          {units}
        </span>
      )}
    </Link>
  );
}
