import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Search,
  RefreshCw,
  FileSpreadsheet,
  Package,
  Archive,
  ArchiveRestore,
  Tag,
  Eye,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StatusBanner } from "@/components/admin/StatusBanner";
import { PageHeader } from "@/components/admin/PageHeader";
import PriceReviewDialog from "@/components/admin/PriceReviewDialog";
import ProductDetailDialog from "@/components/admin/ProductDetailDialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { exportToExcel } from "@shared";
import { PRODUCT_TIER_LABELS } from "@shared";
import { formatNaira } from "@shared/businessRules";
import type { MarketplaceProduct, MarketplaceProductStatus, ProductTier } from "@shared";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: (MarketplaceProductStatus | "all")[] = [
  "all",
  "draft",
  "active",
  "out_of_stock",
  "archived",
];

const statusBadgeClass: Record<MarketplaceProductStatus, string> = {
  active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  draft: "bg-muted text-muted-foreground border-border",
  out_of_stock: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  archived: "bg-destructive/10 text-destructive border-destructive/30",
};

function formatDate(value: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Full stall record enriched with seller contact details. */
export interface StallDetail {
  id: string;
  display_name: string;
  owner_id: string;
  stall_type: string;
  tier: string;
  bio: string | null;
  state: string | null;
  lga: string | null;
  address: string | null;
  verification_status: string;
  /** Seller's full name from profiles */
  seller_name: string | null;
  /** Seller's phone from profiles */
  seller_phone: string | null;
}

export default function MarketplaceProductsPage() {
  const { canManageMarketplace } = useAdminAuth();
  const canManage = canManageMarketplace;

  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  /** Keyed by stall_id — full stall + seller details */
  const [stallMap, setStallMap] = useState<Record<string, StallDetail>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MarketplaceProductStatus | "all">("all");
  const [tierFilter, setTierFilter] = useState<ProductTier | "all">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [priceProduct, setPriceProduct] = useState<MarketplaceProduct | null>(null);
  const [viewProduct, setViewProduct] = useState<MarketplaceProduct | null>(null);
  const [priceFilter, setPriceFilter] = useState<"all" | "pending">("all");

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      // ── 1. Products ────────────────────────────────────────────────────────
      const { data: productRows, error: prodErr } = await supabase
        .from("marketplace_products")
        .select("*")
        .order("created_at", { ascending: false });
      if (prodErr) throw prodErr;

      const rows = (productRows || []) as MarketplaceProduct[];
      setProducts(rows);

      // ── 2. Stalls (full record) ────────────────────────────────────────────
      const stallIds = Array.from(new Set(rows.map((p) => p.stall_id).filter(Boolean)));
      if (stallIds.length === 0) {
        setStallMap({});
        return;
      }

      const { data: stallRows, error: stallErr } = await supabase
        .from("marketplace_stalls")
        .select("id, display_name, owner_id, stall_type, tier, bio, state, lga, address, verification_status")
        .in("id", stallIds);
      if (stallErr) throw stallErr;

      // ── 3. Seller profiles (name + phone) ─────────────────────────────────
      const ownerIds = Array.from(
        new Set((stallRows || []).map((s: { owner_id: string }) => s.owner_id).filter(Boolean)),
      );

      let profileMap: Record<string, { full_name: string | null; phone: string | null }> = {};
      if (ownerIds.length > 0) {
        const { data: profileRows } = await supabase
          .from("profiles")
          .select("id, full_name, phone")
          .in("id", ownerIds);

        (profileRows || []).forEach((p: { id: string; full_name: string | null; phone: string | null }) => {
          profileMap[p.id] = { full_name: p.full_name, phone: p.phone };
        });
      }

      // ── 4. Merge into map keyed by stall_id ───────────────────────────────
      const map: Record<string, StallDetail> = {};
      (stallRows || []).forEach(
        (s: {
          id: string;
          display_name: string;
          owner_id: string;
          stall_type: string;
          tier: string;
          bio: string | null;
          state: string | null;
          lga: string | null;
          address: string | null;
          verification_status: string;
        }) => {
          const prof = profileMap[s.owner_id] ?? { full_name: null, phone: null };
          map[s.id] = {
            id: s.id,
            display_name: s.display_name,
            owner_id: s.owner_id,
            stall_type: s.stall_type,
            tier: s.tier,
            bio: s.bio,
            state: s.state,
            lga: s.lga,
            address: s.address,
            verification_status: s.verification_status,
            seller_name: prof.full_name,
            seller_phone: prof.phone,
          };
        },
      );
      setStallMap(map);
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load marketplace products.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesStatus = statusFilter === "all" || p.status === statusFilter;
      const matchesTier = tierFilter === "all" || p.tier === tierFilter;
      const matchesPrice = priceFilter === "all" || p.price_status === "pending";
      const stall = stallMap[p.stall_id];
      const matchesSearch =
        !term ||
        p.name?.toLowerCase().includes(term) ||
        p.category?.toLowerCase().includes(term) ||
        p.unit?.toLowerCase().includes(term) ||
        stall?.display_name?.toLowerCase().includes(term) ||
        stall?.seller_name?.toLowerCase().includes(term) ||
        stall?.seller_phone?.includes(term);
      return matchesStatus && matchesTier && matchesPrice && matchesSearch;
    });
  }, [products, search, statusFilter, tierFilter, priceFilter, stallMap]);

  const updateStatus = async (product: MarketplaceProduct, status: MarketplaceProductStatus) => {
    if (!canManage) {
      flash(setErrorMessage, "Only admins or Marketplace Staff can moderate marketplace products.");
      return;
    }
    setBusyId(product.id);
    setErrorMessage("");
    try {
      const { error } = await supabase
        .from("marketplace_products")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", product.id);
      if (error) throw error;

      await recordAuditEvent({
        action: "MARKETPLACE_SET_PRODUCT_STATUS",
        entity_type: "marketplace_products",
        entity_id: product.id,
        payload: {
          product_id: product.id,
          name: product.name,
          previous_status: product.status,
          status,
        },
      });

      flash(setSuccessMessage, `Product "${product.name}" set to ${status}.`);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to update product status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleExportExcel = () => {
    const dateStamp = new Date().toISOString().split("T")[0];
    const rows = filteredProducts.map((p, idx) => {
      const stall = stallMap[p.stall_id];
      return {
        "S/N": idx + 1,
        Name: p.name,
        Stall: stall?.display_name || "—",
        "Stall State": stall?.state || "—",
        "Stall LGA": stall?.lga || "—",
        "Seller Name": stall?.seller_name || "—",
        "Seller Phone": stall?.seller_phone || "—",
        Tier: PRODUCT_TIER_LABELS[p.tier] || p.tier,
        Category: p.category || "—",
        Description: p.description || "—",
        "Proposed Price": p.proposed_price ?? "",
        "Supplier Price": p.supplier_price ?? "",
        "Marketplace Price": p.price_per_unit,
        "Price Status": p.price_status,
        Unit: p.unit,
        "Available Quantity": p.available_quantity,
        "Harvest Schedule": p.harvest_schedule || "—",
        Status: p.status,
        Created: formatDate(p.created_at),
      };
    });

    exportToExcel({
      filename: `Marketplace_Products_${dateStamp}.xlsx`,
      sheets: [{ sheetName: "Products", data: rows }],
    });
    flash(setSuccessMessage, `Exported ${filteredProducts.length} products to Excel.`);
  };

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      <PageHeader
        icon={Package}
        title="Marketplace Products"
        subtitle="Approve the price agreed with each supplier, and moderate listings. A product is only on sale once its price is approved."
        actions={
          <>
            <Button
              type="button"
              variant={priceFilter === "pending" ? "default" : "outline"}
              size="sm"
              onClick={() => setPriceFilter((f) => (f === "pending" ? "all" : "pending"))}
              className="gap-1.5 text-xs font-semibold"
            >
              <Tag className="w-3.5 h-3.5" />
              Awaiting price approval ({products.filter((p) => p.price_status === "pending").length})
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
              className="gap-1.5 text-xs font-semibold"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              disabled={filteredProducts.length === 0}
              className="gap-1.5 text-xs font-semibold border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export
            </Button>
          </>
        }
      />

      <div className="surface flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between p-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search product, stall, seller name, phone, category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-muted/40 border-border"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="w-44">
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as MarketplaceProductStatus | "all")}>
              <SelectTrigger className="h-8 text-xs bg-muted/40 border-border">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={opt} className="text-xs">
                    {opt === "all" ? "All Statuses" : opt.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-44">
            <Select value={tierFilter} onValueChange={(v) => setTierFilter(v as ProductTier | "all")}>
              <SelectTrigger className="h-8 text-xs bg-muted/40 border-border">
                <SelectValue placeholder="Tier" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">All Tiers</SelectItem>
                <SelectItem value="organic" className="text-xs">{PRODUCT_TIER_LABELS.organic}</SelectItem>
                <SelectItem value="verified" className="text-xs">{PRODUCT_TIER_LABELS.verified}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {loading && products.length === 0 ? (
        <div className="surface flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading marketplace products...
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="surface py-12 text-center text-sm text-muted-foreground">
          No marketplace products match the current filter.
        </div>
      ) : (
        <div className="surface overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-4 py-3 font-medium">Product</TableHead>
                <TableHead className="px-4 py-3 font-medium">Stall / Seller</TableHead>
                <TableHead className="px-4 py-3 font-medium">Tier</TableHead>
                <TableHead className="px-4 py-3 font-medium">Price</TableHead>
                <TableHead className="px-4 py-3 font-medium">Unit</TableHead>
                <TableHead className="px-4 py-3 font-medium">Available</TableHead>
                <TableHead className="px-4 py-3 font-medium">Status</TableHead>
                <TableHead className="px-4 py-3 text-right font-medium">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProducts.map((product) => {
                const isBusy = busyId === product.id;
                const stall = stallMap[product.stall_id];
                return (
                  <TableRow key={product.id} className="hover:bg-muted/20">
                    <TableCell className="px-4 py-3">
                      <div className="font-medium text-foreground">{product.name}</div>
                      {product.category && (
                        <div className="text-[11px] text-muted-foreground">{product.category}</div>
                      )}
                    </TableCell>

                    {/* Stall name + seller name + phone */}
                    <TableCell className="px-4 py-3 text-xs">
                      <div className="font-medium text-foreground">
                        {stall?.display_name || "—"}
                      </div>
                      {stall?.seller_name && (
                        <div className="text-[11px] text-muted-foreground">{stall.seller_name}</div>
                      )}
                      {stall?.seller_phone && (
                        <div className="text-[11px] font-mono text-emerald-400">{stall.seller_phone}</div>
                      )}
                      {stall?.state && (
                        <div className="text-[11px] text-muted-foreground">
                          {[stall.lga, stall.state].filter(Boolean).join(", ")}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          product.tier === "organic"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            : "bg-blue-500/10 text-blue-400 border-blue-500/30",
                        )}
                      >
                        {PRODUCT_TIER_LABELS[product.tier] || product.tier}
                      </Badge>
                    </TableCell>

                    <TableCell className="px-4 py-3 text-xs">
                      {product.supplier_price != null ? (
                        <>
                          <div className="font-mono text-foreground">{formatNaira(Number(product.price_per_unit) || 0)}</div>
                          <div className="text-[11px] text-muted-foreground">
                            supplier {formatNaira(Number(product.supplier_price))}
                          </div>
                        </>
                      ) : (
                        <div className="text-[11px] text-muted-foreground">
                          proposed {product.proposed_price != null ? formatNaira(Number(product.proposed_price)) : "—"}
                        </div>
                      )}
                      {product.price_status === "pending" && (
                        <span className="mt-1 inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                          {product.supplier_price != null ? `NEW ${formatNaira(Number(product.proposed_price) || 0)}` : "AWAITING APPROVAL"}
                        </span>
                      )}
                      {product.price_status === "rejected" && (
                        <span className="mt-1 inline-flex rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                          REJECTED
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="px-4 py-3 text-xs text-muted-foreground">{product.unit}</TableCell>
                    <TableCell className="px-4 py-3 font-mono text-xs text-foreground">
                      {Number(product.available_quantity) || 0}
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                          statusBadgeClass[product.status] || "bg-muted text-muted-foreground border-border",
                        )}
                      >
                        {product.status.replace(/_/g, " ")}
                      </span>
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setViewProduct(product)}
                              className="h-7 px-2 text-[11px] gap-1"
                            >
                              <Eye className="w-3 h-3" /> View
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage}
                              onClick={() => setPriceProduct(product)}
                              className="h-7 px-2 text-[11px] gap-1"
                            >
                              <Tag className="w-3 h-3" /> Price
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || product.status === "active"}
                              onClick={() => updateStatus(product, "active")}
                              className="h-7 px-2 text-[11px] gap-1 border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
                            >
                              <ArchiveRestore className="w-3 h-3" /> Activate
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || product.status === "archived"}
                              onClick={() => updateStatus(product, "archived")}
                              className="h-7 px-2 text-[11px] gap-1 border-destructive/30 text-destructive hover:bg-destructive/10"
                            >
                              <Archive className="w-3 h-3" /> Archive
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Showing <span className="font-semibold text-foreground">{filteredProducts.length}</span> of{" "}
        <span className="font-semibold text-foreground">{products.length}</span> products.
      </p>

      <PriceReviewDialog
        product={priceProduct}
        stallName={priceProduct ? stallMap[priceProduct.stall_id]?.display_name : undefined}
        onClose={() => setPriceProduct(null)}
        onDone={async (message) => {
          setPriceProduct(null);
          flash(setSuccessMessage, message);
          await loadData();
        }}
      />

      <ProductDetailDialog
        product={viewProduct}
        stall={viewProduct ? stallMap[viewProduct.stall_id] ?? null : null}
        onClose={() => setViewProduct(null)}
      />
    </div>
  );
}
