import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import {
  FileCheck2,
  Package,
  Pencil,
  Plus,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { MarketplaceTierBadge } from "@/components/marketplace/MarketplaceTierBadge";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { showToast } from "@/components/ui/ToastComponent";
import StallOrdersCard from "./StallOrdersCard";
import { formatNaira } from "@shared/businessRules";
import {
  NIGERIA_STATES,
  getLgasForState,
  STALL_TYPE_LABELS,
  PRODUCT_TIER_LABELS,
  type MarketplaceProduct,
  type MarketplaceProductStatus,
  type ProductTier,
  type StallType,
} from "@shared";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const textareaClass =
  "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

const STALL_TYPES = Object.keys(STALL_TYPE_LABELS) as StallType[];
const TIERS = Object.keys(PRODUCT_TIER_LABELS) as ProductTier[];

const PRODUCT_STATUS_LABELS: Record<MarketplaceProductStatus, string> = {
  draft: "Draft",
  active: "Active",
  out_of_stock: "Out of Stock",
  archived: "Archived",
};

const PRODUCT_STATUSES = Object.keys(
  PRODUCT_STATUS_LABELS,
) as MarketplaceProductStatus[];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Shows what the supplier gets, what it sells for, and the approval state. */
function PriceCell({ product }: { product: MarketplaceProduct }) {
  const approved = product.supplier_price != null;
  return (
    <div className="flex flex-col gap-1">
      {approved ? (
        <>
          <span>You get {formatNaira(product.supplier_price ?? 0)}</span>
          <span className="text-xs text-gray-400">Sells at {formatNaira(product.price_per_unit)}</span>
        </>
      ) : (
        <span>You proposed {formatNaira(product.proposed_price ?? 0)}</span>
      )}
      {product.price_status === "pending" && (
        <Badge variant="outline" className="self-start border-amber-500/40 bg-amber-500/10 text-amber-700">
          {approved ? "New price awaiting approval" : "Awaiting price approval"}
        </Badge>
      )}
      {product.price_status === "rejected" && (
        <Badge variant="outline" className="self-start border-red-500/40 bg-red-500/10 text-red-700">
          Price not approved{product.price_note ? `: ${product.price_note}` : ""}
        </Badge>
      )}
    </div>
  );
}

function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <Package className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-gray-500">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface ProductForm {
  id?: string;
  name: string;
  category: string;
  tier: ProductTier;
  unit: string;
  proposed_price: string;
  available_quantity: string;
  harvest_schedule: string;
  status: MarketplaceProductStatus;
  description: string;
  images: string;
}

const EMPTY_PRODUCT: ProductForm = {
  name: "",
  category: "",
  tier: "verified",
  unit: "kg",
  proposed_price: "",
  available_quantity: "",
  harvest_schedule: "",
  status: "draft",
  description: "",
  images: "",
};

export default function MyStall() {
  const { profile } = useAuth();
  const {
    myStall,
    myProducts,
    myStandards,
    producerLoading,
    fetchMyStall,
    saveStall,
    saveProduct,
    deleteProduct,
    addStandard,
  } = useMarketplaceStore();

  const userId = profile?.id;

  const [stallForm, setStallForm] = useState({
    display_name: "",
    stall_type: "individual_farmer" as StallType,
    state: "",
    lga: "",
    address: "",
    bio: "",
  });
  const [savingStall, setSavingStall] = useState(false);

  const [productForm, setProductForm] = useState<ProductForm | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  const [standardForm, setStandardForm] = useState({
    doc_type: "",
    file_url: "",
    notes: "",
  });
  const [savingStandard, setSavingStandard] = useState(false);

  useEffect(() => {
    if (userId) fetchMyStall(userId);
  }, [userId, fetchMyStall]);

  useEffect(() => {
    if (myStall) {
      setStallForm({
        display_name: myStall.display_name ?? "",
        stall_type: myStall.stall_type,
        state: myStall.state ?? "",
        lga: myStall.lga ?? "",
        address: myStall.address ?? "",
        bio: myStall.bio ?? "",
      });
    }
  }, [myStall]);

  const lgaOptions = useMemo(
    () => getLgasForState(stallForm.state),
    [stallForm.state],
  );

  const handleSaveStall = async (e: FormEvent) => {
    e.preventDefault();
    if (!myStall || !userId) return;
    setSavingStall(true);
    try {
      await saveStall({
        id: myStall.id,
        owner_id: userId,
        display_name: stallForm.display_name.trim(),
        slug: slugify(stallForm.display_name),
        stall_type: stallForm.stall_type,
        state: stallForm.state || null,
        lga: stallForm.lga || null,
        address: stallForm.address || null,
        bio: stallForm.bio || null,
      });
      showToast({
        title: "Stall updated",
        description: "Your stall details were saved.",
        variant: "success",
      });
    } catch (err: any) {
      showToast({
        title: "Could not update stall",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setSavingStall(false);
    }
  };

  const startAddProduct = () => setProductForm({ ...EMPTY_PRODUCT });

  const startEditProduct = (p: MarketplaceProduct) =>
    setProductForm({
      id: p.id,
      name: p.name,
      category: p.category ?? "",
      tier: p.tier,
      unit: p.unit,
      proposed_price: String(p.proposed_price ?? p.supplier_price ?? ""),
      available_quantity: String(p.available_quantity ?? ""),
      harvest_schedule: p.harvest_schedule ?? "",
      status: p.status,
      description: p.description ?? "",
      images: (p.images ?? []).join(", "),
    });

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!myStall || !productForm) return;
    if (!productForm.name.trim()) {
      showToast({
        title: "Product name required",
        variant: "warning",
      });
      return;
    }
    setSavingProduct(true);
    try {
      await saveProduct({
        id: productForm.id,
        stall_id: myStall.id,
        name: productForm.name.trim(),
        slug: slugify(productForm.name),
        category: productForm.category || null,
        tier: productForm.tier,
        unit: productForm.unit || "kg",
        proposed_price: Number(productForm.proposed_price) || null,
        available_quantity: Number(productForm.available_quantity) || 0,
        harvest_schedule: productForm.harvest_schedule || null,
        description: productForm.description || null,
        images: productForm.images
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        status: productForm.status,
      });
      showToast({
        title: productForm.id ? "Product updated" : "Product added",
        variant: "success",
      });
      setProductForm(null);
    } catch (err: any) {
      showToast({
        title: "Could not save product",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (p: MarketplaceProduct) => {
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    try {
      await deleteProduct(p.id);
      showToast({ title: "Product deleted", variant: "success" });
    } catch (err: any) {
      showToast({
        title: "Could not delete product",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    }
  };

  const handleAddStandard = async (e: FormEvent) => {
    e.preventDefault();
    if (!myStall || !userId) return;
    if (!standardForm.doc_type.trim() || !standardForm.file_url.trim()) {
      showToast({
        title: "Document type and file URL are required",
        variant: "warning",
      });
      return;
    }
    setSavingStandard(true);
    try {
      await addStandard({
        stall_id: myStall.id,
        doc_type: standardForm.doc_type.trim(),
        file_url: standardForm.file_url.trim(),
        notes: standardForm.notes || null,
        uploaded_by: userId,
      });
      showToast({ title: "Standard uploaded", variant: "success" });
      setStandardForm({ doc_type: "", file_url: "", notes: "" });
    } catch (err: any) {
      showToast({
        title: "Could not upload standard",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setSavingStandard(false);
    }
  };

  if (producerLoading && !myStall) {
    return (
      <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
        <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    );
  }

  if (!myStall) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">
          My Stall
        </h1>
        <EmptyState
          title="You don't have a stall yet"
          description="Open a producer stall to start listing your produce on the Green Card Marketplace."
          action={
            <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
              <Link to="/dashboard/marketplace/become-producer">
                Become a Producer
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">
              {myStall.display_name}
            </h1>
            <p className="text-sm text-gray-500">
              {STALL_TYPE_LABELS[myStall.stall_type]}
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={
            myStall.verification_status === "verified"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
              : "border-amber-500/40 bg-amber-500/10 text-amber-700"
          }
        >
          {myStall.verification_status}
        </Badge>
      </div>

      {/* ── Stall details ── */}
      <Card className="rounded-2xl border-gray-200">
        <CardHeader>
          <CardTitle className="text-base">Stall details</CardTitle>
          <CardDescription>
            Update the public information shown on your stall.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveStall} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="s-name">Stall display name</Label>
              <Input
                id="s-name"
                value={stallForm.display_name}
                onChange={(e) =>
                  setStallForm((p) => ({
                    ...p,
                    display_name: e.target.value,
                  }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="s-type">Stall type</Label>
              <select
                id="s-type"
                className={selectClass}
                value={stallForm.stall_type}
                onChange={(e) =>
                  setStallForm((p) => ({
                    ...p,
                    stall_type: e.target.value as StallType,
                  }))
                }
              >
                {STALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {STALL_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="s-state">State</Label>
                <select
                  id="s-state"
                  className={selectClass}
                  value={stallForm.state}
                  onChange={(e) =>
                    setStallForm((p) => ({
                      ...p,
                      state: e.target.value,
                      lga: "",
                    }))
                  }
                >
                  <option value="">Select state</option>
                  {NIGERIA_STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-lga">LGA</Label>
                <select
                  id="s-lga"
                  className={selectClass}
                  value={stallForm.lga}
                  onChange={(e) =>
                    setStallForm((p) => ({ ...p, lga: e.target.value }))
                  }
                  disabled={!stallForm.state}
                >
                  <option value="">Select LGA</option>
                  {lgaOptions.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="s-address">Address</Label>
              <Input
                id="s-address"
                value={stallForm.address}
                onChange={(e) =>
                  setStallForm((p) => ({ ...p, address: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="s-bio">About your stall</Label>
              <textarea
                id="s-bio"
                rows={3}
                className={textareaClass}
                value={stallForm.bio}
                onChange={(e) =>
                  setStallForm((p) => ({ ...p, bio: e.target.value }))
                }
              />
            </div>

            <Button
              type="submit"
              disabled={savingStall}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {savingStall ? "Saving..." : "Save stall details"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* ── Products ── */}
      <Card className="rounded-2xl border-gray-200">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Products</CardTitle>
            <CardDescription>
              Manage the produce listed on your stall.
            </CardDescription>
          </div>
          <Button
            size="sm"
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={startAddProduct}
          >
            <Plus className="h-4 w-4" />
            Add product
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {productForm && (
            <form
              onSubmit={handleSaveProduct}
              className="space-y-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900">
                  {productForm.id ? "Edit product" : "New product"}
                </h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setProductForm(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Product name</Label>
                  <Input
                    value={productForm.name}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, name: e.target.value } : p,
                      )
                    }
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Input
                    value={productForm.category}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, category: e.target.value } : p,
                      )
                    }
                    placeholder="e.g. Vegetables"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Tier</Label>
                  <select
                    className={selectClass}
                    value={productForm.tier}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, tier: e.target.value as ProductTier } : p,
                      )
                    }
                  >
                    {TIERS.map((t) => (
                      <option key={t} value={t}>
                        {PRODUCT_TIER_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label>Unit</Label>
                  <Input
                    value={productForm.unit}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, unit: e.target.value } : p,
                      )
                    }
                    placeholder="kg, bag, crate"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Your price per unit (₦)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={productForm.proposed_price}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, proposed_price: e.target.value } : p,
                      )
                    }
                  />
                  <p className="text-xs text-gray-500">
                    The amount you want to receive per unit. AgroHeal agrees the
                    final price with you and approves it before the product goes on sale.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label>Available quantity</Label>
                  <Input
                    type="number"
                    min="0"
                    value={productForm.available_quantity}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, available_quantity: e.target.value } : p,
                      )
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <select
                    className={selectClass}
                    value={productForm.status}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p
                          ? {
                              ...p,
                              status: e.target.value as MarketplaceProductStatus,
                            }
                          : p,
                      )
                    }
                  >
                    {PRODUCT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {PRODUCT_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label>Harvest schedule</Label>
                  <Input
                    value={productForm.harvest_schedule}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, harvest_schedule: e.target.value } : p,
                      )
                    }
                    placeholder="e.g. Weekly"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Image URLs (comma-separated)</Label>
                  <Input
                    value={productForm.images}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, images: e.target.value } : p,
                      )
                    }
                    placeholder="https://..., https://..."
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Description</Label>
                  <textarea
                    rows={3}
                    className={textareaClass}
                    value={productForm.description}
                    onChange={(e) =>
                      setProductForm((p) =>
                        p ? { ...p, description: e.target.value } : p,
                      )
                    }
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={savingProduct}
                  className="bg-emerald-600 hover:bg-emerald-700"
                >
                  {savingProduct ? "Saving..." : "Save product"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setProductForm(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {myProducts.length === 0 ? (
            <EmptyState
              title="No products yet"
              description="Add your first product to appear on your stall."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Qty</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {myProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-gray-50/60">
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium text-gray-900">
                            {p.name}
                          </span>
                          <MarketplaceTierBadge
                            tier={p.tier}
                            className="self-start"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{p.unit}</td>
                      <td className="px-4 py-3 text-gray-600">
                        <PriceCell product={p} />
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {p.available_quantity}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary">
                          {PRODUCT_STATUS_LABELS[p.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => startEditProduct(p)}
                            aria-label="Edit product"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteProduct(p)}
                            aria-label="Delete product"
                            className="text-red-600 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {myStall && <StallOrdersCard stallId={myStall.id} />}

      {/* ── Standards uploads ── */}
      <Card className="rounded-2xl border-gray-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCheck2 className="h-4 w-4 text-emerald-600" />
            Standards Uploads
          </CardTitle>
          <CardDescription>
            Upload certification and compliance documents for verification.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleAddStandard}
            className="grid grid-cols-1 gap-4 rounded-2xl border border-gray-200 p-4 sm:grid-cols-3"
          >
            <div className="space-y-1.5">
              <Label>Document type</Label>
              <Input
                value={standardForm.doc_type}
                onChange={(e) =>
                  setStandardForm((p) => ({ ...p, doc_type: e.target.value }))
                }
                placeholder="e.g. Organic Certificate"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>File URL</Label>
              <Input
                value={standardForm.file_url}
                onChange={(e) =>
                  setStandardForm((p) => ({ ...p, file_url: e.target.value }))
                }
                placeholder="https://..."
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Input
                value={standardForm.notes}
                onChange={(e) =>
                  setStandardForm((p) => ({ ...p, notes: e.target.value }))
                }
              />
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                disabled={savingStandard}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                {savingStandard ? "Uploading..." : "Add standard"}
              </Button>
            </div>
          </form>

          {myStandards.length === 0 ? (
            <EmptyState
              title="No standards uploaded"
              description="Add certification documents to support your stall verification."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Document type</th>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Notes</th>
                    <th className="px-4 py-3">Uploaded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {myStandards.map((s) => (
                    <tr key={s.id} className="hover:bg-gray-50/60">
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {s.doc_type}
                      </td>
                      <td className="px-4 py-3">
                        <a
                          href={s.file_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-700 underline-offset-4 hover:underline"
                        >
                          View file
                        </a>
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {s.notes ?? "-"}
                      </td>
                      <td className="px-4 py-3 text-gray-500">
                        {new Date(s.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
