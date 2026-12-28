import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Search,
  RefreshCw,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  BadgeCheck,
  MapPin,
  Store,
  FileText,
  ExternalLink,
  ShieldOff,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { StatusBanner } from "@/components/admin/StatusBanner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { exportToExcel } from "@shared";
import { PRODUCT_TIER_LABELS, STALL_TYPE_LABELS } from "@shared";
import type { MarketplaceStall, StallVerificationStatus } from "@shared";
import { cn } from "@/lib/utils";

interface OwnerInfo {
  full_name: string | null;
  email: string | null;
}

/** A certificate / document a seller uploaded from My Stall → Documents. */
interface StallDocument {
  id: string;
  stall_id: string;
  doc_type: string;
  file_url: string;
  notes: string | null;
  created_at: string;
}

const isImageUrl = (url: string) => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url);

interface RpcResult {
  success: boolean;
  message?: string;
  status?: string;
}

const STATUS_TABS: { value: "all" | StallVerificationStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
];

const verificationBadgeClass: Record<StallVerificationStatus, string> = {
  verified: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  pending: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  rejected: "bg-destructive/10 text-destructive border-destructive/30",
};

function formatDate(value: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function MarketplaceStallsPage() {
  const { profile, canManageMarketplace } = useAdminAuth();
  // Admins and Marketplace Staff can verify stalls.
  const canManage = canManageMarketplace;

  const [stalls, setStalls] = useState<MarketplaceStall[]>([]);
  const [ownerMap, setOwnerMap] = useState<Record<string, OwnerInfo>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | StallVerificationStatus>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [organicStall, setOrganicStall] = useState<MarketplaceStall | null>(null);
  const [organicRef, setOrganicRef] = useState("");
  const [submittingOrganic, setSubmittingOrganic] = useState(false);

  // Documents uploaded by sellers, grouped by stall id.
  const [docsByStall, setDocsByStall] = useState<Record<string, StallDocument[]>>({});
  const [docsStall, setDocsStall] = useState<MarketplaceStall | null>(null);

  const [removeOrganicStall, setRemoveOrganicStall] = useState<MarketplaceStall | null>(null);
  const [removingOrganic, setRemovingOrganic] = useState(false);

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("marketplace_stalls")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data || []) as MarketplaceStall[];
      setStalls(rows);

      // Load every stall's uploaded documents (admins can read all of them).
      if (rows.length > 0) {
        const { data: docs, error: docsErr } = await supabase
          .from("marketplace_stall_standards")
          .select("id, stall_id, doc_type, file_url, notes, created_at")
          .in("stall_id", rows.map((s) => s.id))
          .order("created_at", { ascending: false });
        if (docsErr) throw docsErr;
        const grouped: Record<string, StallDocument[]> = {};
        for (const d of (docs || []) as StallDocument[]) {
          (grouped[d.stall_id] ??= []).push(d);
        }
        setDocsByStall(grouped);
      } else {
        setDocsByStall({});
      }

      const ownerIds = Array.from(new Set(rows.map((s) => s.owner_id).filter(Boolean)));
      if (ownerIds.length > 0) {
        const { data: profs, error: profErr } = await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", ownerIds);
        if (profErr) throw profErr;

        const map: Record<string, OwnerInfo> = {};
        (profs || []).forEach((p: { id: string; full_name: string | null; email: string | null }) => {
          map[p.id] = { full_name: p.full_name, email: p.email };
        });
        setOwnerMap(map);
      } else {
        setOwnerMap({});
      }
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load marketplace stalls.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredStalls = useMemo(() => {
    const term = search.trim().toLowerCase();
    return stalls.filter((s) => {
      const matchesStatus = statusFilter === "all" || s.verification_status === statusFilter;
      const owner = ownerMap[s.owner_id];
      const matchesSearch =
        !term ||
        s.display_name?.toLowerCase().includes(term) ||
        s.slug?.toLowerCase().includes(term) ||
        s.state?.toLowerCase().includes(term) ||
        s.lga?.toLowerCase().includes(term) ||
        owner?.full_name?.toLowerCase().includes(term) ||
        owner?.email?.toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [stalls, search, statusFilter, ownerMap]);

  const setVerification = async (
    stall: MarketplaceStall,
    status: StallVerificationStatus,
    certRef: string | null,
    successText?: string,
  ) => {
    if (!canManage) {
      flash(setErrorMessage, "Only platform admins can verify marketplace stalls.");
      return false;
    }
    if (!profile?.id) return false;

    setBusyId(stall.id);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("marketplace_set_stall_verification", {
        p_stall_id: stall.id,
        p_status: status,
        p_organic_cert_ref: certRef,
      });
      if (error) throw error;

      const result = data as RpcResult | null;
      if (!result?.success) throw new Error(result?.message || "Stall verification failed.");

      await recordAuditEvent({
        action: "MARKETPLACE_SET_STALL_VERIFICATION",
        entity_type: "marketplace_stalls",
        entity_id: stall.id,
        payload: {
          stall_id: stall.id,
          display_name: stall.display_name,
          verification_status: status,
          organic_cert_ref: certRef,
        },
      });

      flash(setSuccessMessage, successText ?? `Stall "${stall.display_name}" marked ${status}.`);
      await loadData();
      return true;
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Stall verification failed.");
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignOrganic = async () => {
    if (!organicStall) return;
    const ref = organicRef.trim();
    if (!ref) {
      flash(setErrorMessage, "An organic certificate reference is required.");
      return;
    }
    setSubmittingOrganic(true);
    const ok = await setVerification(organicStall, "verified", ref);
    setSubmittingOrganic(false);
    if (ok) {
      setOrganicStall(null);
      setOrganicRef("");
    }
  };

  // Verifying again with no certificate reference sets the stall back to
  // Green Card Verified, clears the reference and relabels its Organic
  // products as Verified (done inside marketplace_set_stall_verification).
  const handleRemoveOrganic = async () => {
    if (!removeOrganicStall) return;
    setRemovingOrganic(true);
    const ok = await setVerification(
      removeOrganicStall,
      "verified",
      null,
      `Organic label removed from "${removeOrganicStall.display_name}". Its products are now Green Card Verified.`,
    );
    setRemovingOrganic(false);
    if (ok) setRemoveOrganicStall(null);
  };

  const handleExportExcel = () => {
    const dateStamp = new Date().toISOString().split("T")[0];
    const rows = filteredStalls.map((s, idx) => ({
      "S/N": idx + 1,
      "Stall Name": s.display_name,
      Owner: ownerMap[s.owner_id]?.full_name || "—",
      "Owner Email": ownerMap[s.owner_id]?.email || "—",
      Type: STALL_TYPE_LABELS[s.stall_type] || s.stall_type,
      Tier: PRODUCT_TIER_LABELS[s.tier] || s.tier,
      State: s.state || "—",
      LGA: s.lga || "—",
      Verification: s.verification_status,
      "Organic Cert Ref": s.organic_cert_ref || "—",
      Documents: docsByStall[s.id]?.length ?? 0,
      Created: formatDate(s.created_at),
    }));

    exportToExcel({
      filename: `Marketplace_Stalls_${dateStamp}.xlsx`,
      sheets: [{ sheetName: "Stalls", data: rows }],
    });
    flash(setSuccessMessage, `Exported ${filteredStalls.length} stalls to Excel.`);
  };

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Store className="w-5 h-5 text-primary" />
            Marketplace Stalls
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Review and verify producer stalls — individual farmers, LGA group farms &amp; food processors.
          </p>
        </div>

        <div className="flex items-center gap-2">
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
            disabled={filteredStalls.length === 0}
            className="gap-1.5 text-xs font-semibold border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export
          </Button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between p-3 rounded-xl bg-card border border-border">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/60 border border-border/60">
          {STATUS_TABS.map((tab) => {
            const count = tab.value === "all" ? stalls.length : stalls.filter((s) => s.verification_status === tab.value).length;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all",
                  statusFilter === tab.value
                    ? "bg-card text-foreground shadow-xs border border-border/40"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 md:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search stall, owner, state, LGA..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-muted/40 border-border"
          />
        </div>
      </div>

      {loading && stalls.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading marketplace stalls...
        </div>
      ) : filteredStalls.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
          No marketplace stalls match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-4 py-3 font-medium">Stall</TableHead>
                <TableHead className="px-4 py-3 font-medium">Owner</TableHead>
                <TableHead className="px-4 py-3 font-medium">Type</TableHead>
                <TableHead className="px-4 py-3 font-medium">Tier</TableHead>
                <TableHead className="px-4 py-3 font-medium">Location</TableHead>
                <TableHead className="px-4 py-3 font-medium">Status</TableHead>
                <TableHead className="px-4 py-3 font-medium">Created</TableHead>
                <TableHead className="px-4 py-3 text-right font-medium">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredStalls.map((stall) => {
                const owner = ownerMap[stall.owner_id];
                const isBusy = busyId === stall.id;
                return (
                  <TableRow key={stall.id} className="hover:bg-muted/20">
                    <TableCell className="px-4 py-3">
                      <div className="font-medium text-foreground">{stall.display_name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{stall.slug}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="text-sm text-foreground">{owner?.full_name || "—"}</div>
                      <div className="text-[11px] text-muted-foreground">{owner?.email || "—"}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-foreground">
                      {STALL_TYPE_LABELS[stall.stall_type] || stall.stall_type}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          stall.tier === "organic"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            : "bg-blue-500/10 text-blue-400 border-blue-500/30",
                        )}
                      >
                        {PRODUCT_TIER_LABELS[stall.tier] || stall.tier}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="w-3 h-3 text-primary" />
                        {stall.state || "—"}
                        {stall.lga ? ` • ${stall.lga}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase",
                          verificationBadgeClass[stall.verification_status] || "bg-muted text-muted-foreground border-border",
                        )}
                      >
                        {stall.verification_status === "verified" && <CheckCircle2 className="w-3 h-3" />}
                        {stall.verification_status === "rejected" && <XCircle className="w-3 h-3" />}
                        {stall.verification_status}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(stall.created_at)}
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
                              onClick={() => setDocsStall(stall)}
                              className="h-7 px-2 text-[11px] gap-1"
                              title="See the certificates and documents this seller uploaded"
                            >
                              <FileText className="w-3 h-3" /> Documents ({docsByStall[stall.id]?.length ?? 0})
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || stall.verification_status === "verified"}
                              onClick={() => setVerification(stall, "verified", stall.organic_cert_ref)}
                              className="h-7 px-2 text-[11px] gap-1 border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Verify
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || stall.verification_status === "rejected"}
                              onClick={() => setVerification(stall, "rejected", null)}
                              className="h-7 px-2 text-[11px] gap-1 border-destructive/30 text-destructive hover:bg-destructive/10"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage}
                              onClick={() => {
                                setOrganicStall(stall);
                                setOrganicRef(stall.organic_cert_ref || "");
                              }}
                              className="h-7 px-2 text-[11px] gap-1"
                            >
                              <BadgeCheck className="w-3 h-3" /> Organic
                            </Button>
                            {stall.tier === "organic" && stall.verification_status === "verified" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!canManage}
                                onClick={() => setRemoveOrganicStall(stall)}
                                className="h-7 px-2 text-[11px] gap-1 border-amber-500/30 text-amber-500 hover:bg-amber-500/10"
                              >
                                <ShieldOff className="w-3 h-3" /> Remove Organic
                              </Button>
                            )}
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
        Showing <span className="font-semibold text-foreground">{filteredStalls.length}</span> of{" "}
        <span className="font-semibold text-foreground">{stalls.length}</span> stalls.
      </p>

      <Dialog
        open={Boolean(organicStall)}
        onOpenChange={(open) => {
          if (!open) {
            setOrganicStall(null);
            setOrganicRef("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <BadgeCheck className="w-4 h-4 text-primary" />
              Assign Organic Tier
            </DialogTitle>
            <DialogDescription className="text-xs">
              Provide the organic certification reference for{" "}
              <span className="font-semibold text-foreground">{organicStall?.display_name}</span>. This verifies the
              stall and assigns the Green Card Organic tier.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Uploaded documents ({organicStall ? docsByStall[organicStall.id]?.length ?? 0 : 0})
            </p>
            {organicStall && renderDocList(docsByStall[organicStall.id] ?? [])}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="organic-ref" className="text-xs">
              Organic Certificate Reference
            </Label>
            <Input
              id="organic-ref"
              value={organicRef}
              onChange={(e) => setOrganicRef(e.target.value)}
              placeholder="e.g. NAFDAC-ORG-2026-00123"
              className="text-xs"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOrganicStall(null);
                setOrganicRef("");
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={submittingOrganic}
              onClick={handleAssignOrganic}
              className="text-xs font-semibold gap-1.5"
            >
              {submittingOrganic ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BadgeCheck className="w-3.5 h-3.5" />}
              Verify &amp; Assign Organic
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Documents the seller uploaded */}
      <Dialog open={Boolean(docsStall)} onOpenChange={(open) => !open && setDocsStall(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-primary" />
              Documents — {docsStall?.display_name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Certificates and permits the seller uploaded from My Stall → Documents. Check these before
              verifying the stall or assigning the Organic tier.
              {docsStall?.organic_cert_ref && (
                <>
                  {" "}Current organic certificate reference:{" "}
                  <span className="font-semibold text-foreground">{docsStall.organic_cert_ref}</span>.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {docsStall && renderDocList(docsByStall[docsStall.id] ?? [])}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDocsStall(null)} className="text-xs">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove the Organic tier */}
      <Dialog
        open={Boolean(removeOrganicStall)}
        onOpenChange={(open) => !open && !removingOrganic && setRemoveOrganicStall(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <ShieldOff className="w-4 h-4 text-amber-500" />
              Remove Organic tier?
            </DialogTitle>
            <DialogDescription className="text-xs">
              <span className="font-semibold text-foreground">{removeOrganicStall?.display_name}</span> will stay
              verified and keep selling, but as <strong>Green Card Verified</strong>. All its products labelled
              Organic will be changed to Verified, and the certificate reference
              {removeOrganicStall?.organic_cert_ref ? ` (${removeOrganicStall.organic_cert_ref})` : ""} will be
              cleared. You can assign Organic again later with a new reference.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={removingOrganic}
              onClick={() => setRemoveOrganicStall(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={removingOrganic}
              onClick={handleRemoveOrganic}
              className="text-xs font-semibold gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
            >
              {removingOrganic ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldOff className="w-3.5 h-3.5" />}
              Remove Organic
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function renderDocList(docs: StallDocument[]) {
  if (docs.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        This seller hasn't uploaded any documents yet.
      </p>
    );
  }
  return (
    <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-3 rounded-lg border border-border p-2.5">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted flex items-center justify-center">
            {isImageUrl(d.file_url) ? (
              <img src={d.file_url} alt={d.doc_type} className="h-full w-full object-cover" />
            ) : (
              <FileText className="w-5 h-5 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-foreground">{d.doc_type}</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {d.notes ? `${d.notes} · ` : ""}uploaded {formatDate(d.created_at)}
            </p>
          </div>
          <a
            href={d.file_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-primary hover:bg-muted"
          >
            Open <ExternalLink className="w-3 h-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}
