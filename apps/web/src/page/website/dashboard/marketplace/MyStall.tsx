/**
 * My Stall — the seller's home on the marketplace.
 *
 * Tabs (each can be opened directly with ?tab=...):
 *   overview   step-by-step guide showing what is done and what is next
 *   products   add / edit products with photo upload; shows if buyers can see each one
 *   orders     orders to deliver to the NDC, replacement requests
 *   details    stall name, type, location, description
 *   documents  certificates uploaded for verification
 *
 * Building blocks live in ./stall/.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Package, Plus, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { showToast } from "@/components/ui/ToastComponent";
import { removeMarketplaceFile } from "@/lib/marketplaceUploads";
import { STALL_TYPE_LABELS, type MarketplaceProduct } from "@shared";
import StallOrdersCard from "./StallOrdersCard";
import StallSetupGuide, { type StallTab } from "./stall/StallSetupGuide";
import StallDetailsCard from "./stall/StallDetailsCard";
import StandardsCard from "./stall/StandardsCard";
import ProductEditor from "./stall/ProductEditor";
import ProductList from "./stall/ProductList";
import { errorMessage } from "./stall/stallHelpers";

const TABS: StallTab[] = ["overview", "products", "orders", "details", "documents"];

const STALL_STATUS: Record<string, { label: string; className: string }> = {
  verified: { label: "Verified", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700" },
  pending: { label: "Waiting for verification", className: "border-amber-500/40 bg-amber-500/10 text-amber-700" },
  rejected: { label: "Not verified", className: "border-red-500/40 bg-red-500/10 text-red-700" },
};

export default function MyStall() {
  const { profile } = useAuth();
  const userId = profile?.id;
  const {
    myStall,
    myProducts,
    producerLoading,
    stallOrders,
    fetchMyStall,
    fetchStallOrders,
    deleteProduct,
  } = useMarketplaceStore();

  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab") as StallTab | null;
  const tab: StallTab = tabParam && TABS.includes(tabParam) ? tabParam : "overview";
  const goTo = (t: StallTab) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (t === "overview") next.delete("tab");
        else next.set("tab", t);
        return next;
      },
      { replace: true },
    );

  // null = closed, "new" = adding, a product = editing it
  const [editing, setEditing] = useState<MarketplaceProduct | "new" | null>(null);

  useEffect(() => {
    if (userId) fetchMyStall(userId);
  }, [userId, fetchMyStall]);

  useEffect(() => {
    if (myStall?.id) fetchStallOrders(myStall.id);
  }, [myStall?.id, fetchStallOrders]);

  const ordersToHandle = useMemo(
    () =>
      stallOrders.filter(
        (o) =>
          (o.status === "paid") ||
          (o.status === "disputed" && o.replacement_status === "awaiting_vendor"),
      ).length,
    [stallOrders],
  );

  const handleDelete = async (p: MarketplaceProduct) => {
    if (
      !window.confirm(
        `Delete "${p.name}"? This cannot be undone.\n\nTip: to stop selling it but keep its history, edit it and set the status to Archived.`,
      )
    )
      return;
    try {
      await deleteProduct(p.id);
      for (const url of p.images ?? []) void removeMarketplaceFile(url);
      if (editing !== "new" && editing?.id === p.id) setEditing(null);
      showToast({ title: "Product deleted", variant: "success" });
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      const hasOrders = code === "23503" || /foreign key/i.test(errorMessage(err, ""));
      showToast({
        title: "Could not delete product",
        description: hasOrders
          ? "This product already has orders, so it must be kept. Edit it and set the status to Archived to stop selling it."
          : (errorMessage(err)),
        variant: "error",
      });
    }
  };

  if (producerLoading && !myStall) {
    return (
      <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
        <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    );
  }

  if (!myStall || !userId) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">My Stall</h1>
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Store className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">You don't have a stall yet</h3>
          <p className="mt-1 max-w-sm text-xs text-gray-500">
            Open a producer stall to start selling your produce on the Green Card Marketplace.
          </p>
          <Button asChild className="mt-4 bg-emerald-600 hover:bg-emerald-700">
            <Link to="/dashboard/marketplace/become-producer">Become a Producer</Link>
          </Button>
        </div>
      </div>
    );
  }

  const status = STALL_STATUS[myStall.verification_status] ?? STALL_STATUS.pending;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">{myStall.display_name}</h1>
            <p className="text-sm text-gray-500">{STALL_TYPE_LABELS[myStall.stall_type]}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={status.className}>
            {status.label}
          </Badge>
          <Button
            size="sm"
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={() => {
              setEditing("new");
              goTo("products");
            }}
          >
            <Plus className="h-4 w-4" /> Add product
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => goTo(v as StallTab)}>
        <div className="overflow-x-auto">
          <TabsList className="h-auto">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="products">Products ({myProducts.length})</TabsTrigger>
            <TabsTrigger value="orders">
              Orders
              {ordersToHandle > 0 && (
                <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">
                  {ordersToHandle}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="details">Stall details</TabsTrigger>
            <TabsTrigger value="documents">Documents</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-4">
          <StallSetupGuide
            stall={myStall}
            products={myProducts}
            ordersToHandle={ordersToHandle}
            onGo={goTo}
          />
        </TabsContent>

        <TabsContent value="products" className="mt-4 space-y-4">
          {editing ? (
            <ProductEditor
              key={editing === "new" ? "new" : editing.id}
              stall={myStall}
              product={editing === "new" ? null : editing}
              onClose={() => setEditing(null)}
            />
          ) : (
            <Card className="rounded-2xl border-gray-200">
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-base">Your products</CardTitle>
                  <CardDescription>
                    Each product shows whether buyers can see it and, if not, what is missing.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => setEditing("new")}
                >
                  <Plus className="h-4 w-4" /> Add product
                </Button>
              </CardHeader>
              <CardContent>
                {myProducts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                      <Package className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-semibold text-gray-900">No products yet</h3>
                    <p className="mt-1 max-w-sm text-xs text-gray-500">
                      Add your first product: a name, a few photos, the price you want and how much you have.
                    </p>
                    <Button
                      className="mt-4 bg-emerald-600 hover:bg-emerald-700"
                      onClick={() => setEditing("new")}
                    >
                      <Plus className="h-4 w-4" /> Add your first product
                    </Button>
                  </div>
                ) : (
                  <ProductList
                    stall={myStall}
                    products={myProducts}
                    onEdit={(p) => setEditing(p)}
                    onDelete={handleDelete}
                  />
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="orders" className="mt-4">
          <StallOrdersCard stallId={myStall.id} />
        </TabsContent>

        <TabsContent value="details" className="mt-4">
          <StallDetailsCard key={myStall.updated_at} stall={myStall} />
        </TabsContent>

        <TabsContent value="documents" className="mt-4">
          <StandardsCard stall={myStall} userId={userId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
