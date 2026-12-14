import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Minus,
  PackageSearch,
  Plus,
  Store,
  Tag,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { MarketplaceTierBadge } from "@/components/marketplace/MarketplaceTierBadge";
import { MarketplaceEmptyState } from "@/components/marketplace/MarketplaceEmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { showToast } from "@/components/ui/ToastComponent";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceProduct, MarketplaceStall } from "@shared";

export default function MarketplaceProductDetail() {
  const { slug } = useParams<{ slug: string }>();
  const addToCart = useMarketplaceStore((s) => s.addToCart);

  const [product, setProduct] = useState<MarketplaceProduct | null>(null);
  const [stall, setStall] = useState<MarketplaceStall | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!slug) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setProduct(null);
      setStall(null);
      setActiveImage(0);
      setQuantity(1);

      const { data: productRow } = await supabase
        .from("marketplace_products")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();

      if (!active) return;

      if (!productRow) {
        setLoading(false);
        return;
      }

      const foundProduct = productRow as MarketplaceProduct;
      setProduct(foundProduct);

      const { data: stallRow } = await supabase
        .from("marketplace_stalls")
        .select("*")
        .eq("id", foundProduct.stall_id)
        .maybeSingle();

      if (!active) return;
      setStall((stallRow as MarketplaceStall) || null);
      setLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  const gallery = product?.images?.length ? product.images : [];
  const inStock = !!product && product.status === "active" && product.available_quantity > 0;
  const maxQty = product && product.available_quantity > 0 ? product.available_quantity : undefined;

  const clampQty = (value: number) => {
    const next = Math.max(1, Math.floor(Number.isFinite(value) ? value : 1));
    return maxQty ? Math.min(next, maxQty) : next;
  };

  const handleAddToCart = () => {
    if (!product || !inStock) return;
    addToCart(product, quantity);
    showToast({ variant: "success", title: "Added to cart" });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-400">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
          <MarketplaceEmptyState
            icon={PackageSearch}
            title="Product not found"
            description="This listing may have been removed or is no longer available."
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
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          to="/marketplace"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-emerald-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to marketplace
        </Link>

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Gallery */}
          <div>
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-gray-200 bg-emerald-50">
              {gallery.length > 0 ? (
                <img
                  src={gallery[activeImage]}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-emerald-300">
                  <MapPin className="h-10 w-10" />
                </div>
              )}

              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={() =>
                      setActiveImage((i) => (i - 1 + gallery.length) % gallery.length)
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-gray-700 shadow-sm transition hover:bg-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={() => setActiveImage((i) => (i + 1) % gallery.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-gray-700 shadow-sm transition hover:bg-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {gallery.map((image, index) => (
                  <button
                    key={`${image}-${index}`}
                    type="button"
                    onClick={() => setActiveImage(index)}
                    className={`h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl border-2 transition ${
                      index === activeImage
                        ? "border-emerald-500"
                        : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={image}
                      alt={`${product.name} ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details */}
          <div className="flex flex-col">
            <MarketplaceTierBadge tier={product.tier} className="w-fit" />

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
              {product.name}
            </h1>

            {product.category && (
              <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">
                <Tag className="h-3.5 w-3.5" />
                {product.category}
              </span>
            )}

            <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-2xl font-bold text-emerald-700">
                    {formatNaira(product.price_per_unit)}
                  </p>
                  <p className="text-xs text-gray-400">per {product.unit}</p>
                </div>
                <span
                  className={`text-xs font-medium ${
                    inStock ? "text-gray-500" : "text-red-500"
                  }`}
                >
                  {inStock
                    ? `${product.available_quantity} ${product.unit} available`
                    : "Out of stock"}
                </span>
              </div>

              {product.harvest_schedule && (
                <div className="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4 text-sm text-gray-600">
                  <CalendarDays className="h-4 w-4 text-emerald-500" />
                  <span>
                    Harvest schedule:{" "}
                    <span className="font-medium text-gray-800">
                      {product.harvest_schedule}
                    </span>
                  </span>
                </div>
              )}

              <div className="mt-5 flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity((q) => clampQty(q - 1))}
                    className="rounded-xl"
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    type="number"
                    min={1}
                    max={maxQty}
                    value={quantity}
                    onChange={(e) => setQuantity(clampQty(Number(e.target.value)))}
                    className="w-16 rounded-xl text-center"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Increase quantity"
                    onClick={() => setQuantity((q) => clampQty(q + 1))}
                    className="rounded-xl"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>

                <Button
                  onClick={handleAddToCart}
                  disabled={!inStock}
                  className="flex-1 rounded-xl bg-emerald-600 font-semibold hover:bg-emerald-700"
                >
                  Join the Order
                </Button>
              </div>
            </div>

            {product.description && (
              <div className="mt-6">
                <h2 className="text-sm font-semibold text-gray-900">
                  About this produce
                </h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-600">
                  {product.description}
                </p>
              </div>
            )}

            {stall && (
              <Link
                to={`/marketplace/stall/${stall.slug}`}
                className="mt-6 flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Store className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {stall.display_name}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-gray-400">
                    <MapPin className="h-3 w-3" />
                    {[stall.lga, stall.state].filter(Boolean).join(", ") ||
                      "Nigeria"}
                  </p>
                </div>
                <ChevronRight className="ml-auto h-4 w-4 text-gray-400" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
