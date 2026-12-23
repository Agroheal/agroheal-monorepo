import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BadgeCheck,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  PackageSearch,
  Store,
  XCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { type StallStandard } from "@/store/useMarketplaceStore";
import { MarketplaceTierBadge } from "@/components/marketplace/MarketplaceTierBadge";
import { MarketplaceProductCard } from "@/components/marketplace/MarketplaceProductCard";
import { ExpandableText } from "@/components/marketplace/ExpandableText";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { STALL_TYPE_LABELS, isProductOnSale } from "@shared";
import type { MarketplaceProduct, MarketplaceStall } from "@shared";

function humanizeDocType(docType: string): string {
  const spaced = docType.replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function VerificationBadge({ status }: { status: MarketplaceStall["verification_status"] }) {
  if (status === "verified") {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-500/40 bg-emerald-500/10 font-semibold text-emerald-700"
      >
        <BadgeCheck className="h-3 w-3" />
        Verified
      </Badge>
    );
  }
  if (status === "rejected") {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-red-500/40 bg-red-500/10 font-semibold text-red-700"
      >
        <XCircle className="h-3 w-3" />
        Rejected
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="gap-1 border-amber-500/40 bg-amber-500/10 font-semibold text-amber-700"
    >
      <Clock className="h-3 w-3" />
      Pending
    </Badge>
  );
}

export default function MarketplaceStallDetail() {
  const { slug } = useParams<{ slug: string }>();

  const [stall, setStall] = useState<MarketplaceStall | null>(null);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [standards, setStandards] = useState<StallStandard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!slug) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setStall(null);
      setProducts([]);
      setStandards([]);

      const { data: stallRow } = await supabase
        .from("marketplace_stalls")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();

      if (!active) return;

      if (!stallRow) {
        setLoading(false);
        return;
      }

      const foundStall = stallRow as MarketplaceStall;
      setStall(foundStall);

      const [{ data: productRows }, { data: standardRows }] = await Promise.all([
        supabase
          .from("marketplace_products")
          .select("*")
          .eq("stall_id", foundStall.id)
          .eq("status", "active")
          .order("created_at", { ascending: false }),
        supabase
          .from("marketplace_stall_standards")
          .select("*")
          .eq("stall_id", foundStall.id)
          .order("created_at", { ascending: false }),
      ]);

      if (!active) return;
      // Only products with admin-approved prices are on sale.
      setProducts(((productRows as MarketplaceProduct[]) || []).filter(isProductOnSale));
      setStandards((standardRows as StallStandard[]) || []);
      setLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  const location = useMemo(
    () => [stall?.address, stall?.lga, stall?.state].filter(Boolean).join(", "),
    [stall],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-400">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!stall) {
    return (
      <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
          <MarketplaceEmptyState
            icon={PackageSearch}
            title="Producer not found"
            description="This stall may have been removed or is unavailable."
            action={
              <Button asChild className="rounded-xl">
                <Link to="/marketplace">Back to marketplace</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          to="/marketplace"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-emerald-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to marketplace
        </Link>

        {/* Producer profile */}
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <Store className="h-7 w-7" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-gray-900">
                  {stall.display_name}
                </h1>
                <MarketplaceTierBadge tier={stall.tier} />
                <VerificationBadge status={stall.verification_status} />
              </div>

              <p className="mt-1 text-sm font-medium text-emerald-700">
                {STALL_TYPE_LABELS[stall.stall_type]}
              </p>

              {location && (
                <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
                  <MapPin className="h-4 w-4 text-gray-400" />
                  {location}
                </p>
              )}

              {stall.bio && (
                <ExpandableText text={stall.bio} previewChars={220} className="mt-3" />
              )}
            </div>
          </div>
        </div>

        {/* Products */}
        <section className="mt-8">
          <h2 className="mb-4 text-lg font-semibold text-gray-900">
            Available produce
          </h2>
          {products.length === 0 ? (
            <MarketplaceEmptyState
              title="No active listings"
              description="This producer has no active produce available right now."
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              {products.map((product) => (
                <MarketplaceProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>

        {/* Production & processing standards */}
        <section className="mt-8">
          <h2 className="mb-4 text-lg font-semibold text-gray-900">
            Production &amp; processing standards
          </h2>
          {standards.length === 0 ? (
            <MarketplaceEmptyState
              icon={FileText}
              title="No standards uploaded"
              description="This producer has not uploaded any production or processing standards yet."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {standards.map((standard) => (
                <li
                  key={standard.id}
                  className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900">
                        {humanizeDocType(standard.doc_type)}
                      </p>
                      {standard.notes && (
                        <p className="mt-1 text-sm leading-relaxed text-gray-600">
                          {standard.notes}
                        </p>
                      )}
                      {standard.file_url && (
                        <a
                          href={standard.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View document
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
