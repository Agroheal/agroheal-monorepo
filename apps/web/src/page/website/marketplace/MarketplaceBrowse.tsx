import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { MarketplaceProductCard } from "@/components/marketplace/MarketplaceProductCard";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";
import { MarketplaceHero } from "@/components/marketplace/MarketplaceHero";
import type { MarketplaceStall } from "@shared";

// Insert a full-width banner after every 2 rows of the widest (5-column) grid.
const BANNER_EVERY = 10;

function FestiveDiscountBanner() {
  return (
    <div className="col-span-full flex flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-lime-500 px-6 py-8 text-center text-white shadow-sm">
      <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-white/85">
        Festive period
      </span>
      <span className="text-3xl font-extrabold leading-none sm:text-4xl">
        70% discount
      </span>
    </div>
  );
}

function MemberInstalmentBanner() {
  return (
    <div className="col-span-full flex items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 px-6 py-8 text-center shadow-sm">
      <span className="text-base font-bold text-emerald-900 sm:text-lg">
        Any instalment payment to become a member
      </span>
    </div>
  );
}


export default function MarketplaceBrowse() {
  const stalls = useMarketplaceStore((s) => s.stalls);
  const products = useMarketplaceStore((s) => s.products);
  const browseLoading = useMarketplaceStore((s) => s.browseLoading);
  const browseLoaded = useMarketplaceStore((s) => s.browseLoaded);
  const fetchBrowse = useMarketplaceStore((s) => s.fetchBrowse);

  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [categoryFilter, setCategoryFilter] = useState(searchParams.get("category") ?? "all");
  const [locationFilter, setLocationFilter] = useState(searchParams.get("location") ?? "all");

  useEffect(() => {
    void fetchBrowse();
  }, [fetchBrowse]);

  // Keep the filters in sync with the header search (?q= / ?category= / ?location=).
  useEffect(() => {
    setSearch(searchParams.get("q") ?? "");
    setCategoryFilter(searchParams.get("category") ?? "all");
    setLocationFilter(searchParams.get("location") ?? "all");
  }, [searchParams]);

  // Product rows only carry a stall id — join with stalls for name/location search.
  const stallById = useMemo(() => {
    const map = new Map<string, MarketplaceStall>();
    stalls.forEach((s) => map.set(s.id, s));
    return map;
  }, [stalls]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;

      const stall = stallById.get(p.stall_id);
      if (locationFilter !== "all" && stall?.state !== locationFilter) return false;

      if (!q) return true;
      const haystack = [p.name, p.category ?? "", stall?.display_name ?? ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [products, search, categoryFilter, locationFilter, stallById]);

  const isLoading = browseLoading && !browseLoaded;
  const hasFilters =
    search.trim() !== "" || categoryFilter !== "all" || locationFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setCategoryFilter("all");
    setLocationFilter("all");
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <MarketplaceHero stalls={stalls} />

        {/* Results */}
        <div id="marketplace-listings" className="scroll-mt-28">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-400">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
            <p className="mt-3 text-sm">Loading marketplace…</p>
          </div>
        ) : filtered.length === 0 ? (
          <MarketplaceEmptyState
            title={hasFilters ? "No produce matches your search" : "No listings yet"}
            description={
              hasFilters
                ? "Try a different search term, category or location."
                : "Verified producers haven't published any active listings yet. Check back soon."
            }
            action={
              hasFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="mb-3 text-sm text-gray-500">
              {filtered.length} {filtered.length === 1 ? "listing" : "listings"}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map((product, index) => {
                const position = index + 1;
                const showBanner = position % BANNER_EVERY === 0;
                const bannerIndex = Math.floor(position / BANNER_EVERY) - 1;
                return (
                  <Fragment key={product.id}>
                    <MarketplaceProductCard product={product} />
                    {showBanner &&
                      (bannerIndex % 2 === 0 ? (
                        <FestiveDiscountBanner />
                      ) : (
                        <MemberInstalmentBanner />
                      ))}
                  </Fragment>
                );
              })}
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
}
