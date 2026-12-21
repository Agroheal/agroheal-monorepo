import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { MarketplaceProductCard } from "@/components/marketplace/MarketplaceProductCard";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";

/** `public` renders inside the marketplace header; `dashboard` renders inside the dashboard chrome. */
export default function MarketplaceWishlist({
  variant = "public",
}: {
  variant?: "public" | "dashboard";
}) {
  const wishlist = useMarketplaceStore((s) => s.wishlist);

  const content = (
    <>
      <h1 className="text-2xl font-bold text-gray-900">
        {variant === "dashboard" ? "Wishlist" : "My Wishlist"}
      </h1>
      <p className="mt-1 text-sm text-gray-500">
        {wishlist.length} {wishlist.length === 1 ? "saved item" : "saved items"}
      </p>

      <div className="mt-6">
        {wishlist.length === 0 ? (
          <MarketplaceEmptyState
            icon={Heart}
            title="Your wishlist is empty"
            description="Tap the heart on any product to save it here."
            action={
              <Link
                to="/marketplace"
                className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
              >
                Browse the marketplace
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {wishlist.map((product) => (
              <MarketplaceProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </>
  );

  if (variant === "dashboard") {
    return <div className="mx-auto max-w-7xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">{content}</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{content}</div>
    </div>
  );
}
