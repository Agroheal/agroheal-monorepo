import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { cn } from "@/lib/utils";

/** "Wishlist (n)" link to the saved items page. */
export function MarketplaceWishlistButton({ className }: { className?: string }) {
  const count = useMarketplaceStore((s) => s.wishlist.length);

  return (
    <Link
      to="/marketplace/wishlist"
      className={cn(
        "inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:border-emerald-300 hover:text-emerald-700 lg:px-3",
        className,
      )}
      aria-label={`Wishlist, ${count} item${count === 1 ? "" : "s"}`}
      title={count ? `${count} saved item${count === 1 ? "" : "s"}` : "Your wishlist is empty"}
    >
      <Heart className="h-4 w-4" />
      <span className="hidden lg:inline">Wishlist</span>
      {count > 0 && (
        <span className="rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
          {count}
        </span>
      )}
    </Link>
  );
}
