import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { Loader2, MapPin, Search, Store } from "lucide-react";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { MarketplaceProductCard } from "@/components/marketplace/MarketplaceProductCard";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";
import { MarketplaceCartButton } from "@/components/marketplace/MarketplaceCartButton";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PRODUCT_TIER_LABELS } from "@shared";
import type { MarketplaceStall, ProductTier } from "@shared";

type TierFilter = "all" | ProductTier;

export default function MarketplaceBrowse() {
  const stalls = useMarketplaceStore((s) => s.stalls);
  const products = useMarketplaceStore((s) => s.products);
  const browseLoading = useMarketplaceStore((s) => s.browseLoading);
  const browseLoaded = useMarketplaceStore((s) => s.browseLoaded);
  const fetchBrowse = useMarketplaceStore((s) => s.fetchBrowse);

  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<TierFilter>("all");
  const [stateFilter, setStateFilter] = useState("all");

  useEffect(() => {
    void fetchBrowse();
  }, [fetchBrowse]);

  // Product rows don't carry location — join with stalls to expose state.
  const stallById = useMemo(() => {
    const map = new Map<string, MarketplaceStall>();
    stalls.forEach((s) => map.set(s.id, s));
    return map;
  }, [stalls]);

  const availableStates = useMemo(() => {
    const set = new Set<string>();
    stalls.forEach((s) => {
      if (s.state) set.add(s.state);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stalls]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (tier !== "all" && p.tier !== tier) return false;

      const stall = stallById.get(p.stall_id);
      if (stateFilter !== "all" && stall?.state !== stateFilter) return false;

      if (!q) return true;
      const haystack = [p.name, p.category ?? "", stall?.display_name ?? ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [products, tier, search, stateFilter, stallById]);

  const isLoading = browseLoading && !browseLoaded;
  const hasFilters =
    search.trim() !== "" || tier !== "all" || stateFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setTier("all");
    setStateFilter("all");
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-emerald-700">
              <Store className="h-3.5 w-3.5" />
              Green Card Marketplace
            </span>
            <MarketplaceCartButton />
          </div>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
            Fresh from verified producers
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
            Browse traceable produce from Green Card Organic and Verified
            producers, then join a bulk order.
          </p>
        </header>

        {/* Filters */}
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                setSearch(e.target.value)
              }
              placeholder="Search produce, category or farm…"
              className="rounded-xl pl-9"
            />
          </div>

          <Tabs
            value={tier}
            onValueChange={(value) => setTier(value as TierFilter)}
            className="w-full sm:w-auto"
          >
            <TabsList className="w-full rounded-xl sm:w-auto">
              <TabsTrigger
                value="all"
                className="flex-1 px-2 text-xs sm:flex-none sm:px-3 sm:text-sm"
              >
                All
              </TabsTrigger>
              <TabsTrigger
                value="organic"
                className="flex-1 px-2 text-xs sm:flex-none sm:px-3 sm:text-sm"
              >
                <span className="sm:hidden">Organic</span>
                <span className="hidden sm:inline">
                  {PRODUCT_TIER_LABELS.organic}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="verified"
                className="flex-1 px-2 text-xs sm:flex-none sm:px-3 sm:text-sm"
              >
                <span className="sm:hidden">Verified</span>
                <span className="hidden sm:inline">
                  {PRODUCT_TIER_LABELS.verified}
                </span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative sm:w-52">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <select
              value={stateFilter}
              onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                setStateFilter(e.target.value)
              }
              className="h-9 w-full appearance-none rounded-xl border border-input bg-transparent pl-9 pr-8 text-sm text-gray-700 shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="all">All locations</option>
              {availableStates.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Results */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-400">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
            <p className="mt-3 text-sm">Loading marketplace…</p>
          </div>
        ) : filtered.length === 0 ? (
          <MarketplaceEmptyState
            title={hasFilters ? "No produce matches your filters" : "No listings yet"}
            description={
              hasFilters
                ? "Try a different search term, tier or location."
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
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map((product) => (
                <MarketplaceProductCard key={product.id} product={product} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
