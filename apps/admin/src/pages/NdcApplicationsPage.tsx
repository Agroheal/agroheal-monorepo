import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Search,
  RefreshCw,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  Building2,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StatusBanner } from "@/components/admin/StatusBanner";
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
import type { NdcApplication, NdcApplicationStatus } from "@shared";
import { cn } from "@/lib/utils";

const STATUS_FILTERS: { value: NdcApplicationStatus | "all"; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
];

const STATUS_BADGE: Record<NdcApplicationStatus, string> = {
  pending: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  approved: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30",
  rejected: "bg-red-500/10 text-red-500 border-red-500/30",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function NdcApplicationsPage() {
  const { isAdmin, isSuperDeveloper, profile } = useAdminAuth();
  const canManage = isAdmin || isSuperDeveloper;

  // A headquarters operator (the member an admin linked to a HQ centre) may
  // review applications submitted under that headquarters. This mirrors the
  // ndc_review_application RPC check so the buttons are live for the right
  // person and stay disabled for everyone else.
  const [myHqIds, setMyHqIds] = useState<Set<string>>(new Set());

  const [applications, setApplications] = useState<NdcApplication[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [hqNames, setHqNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<NdcApplicationStatus | "all">("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("ndc_applications")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data || []) as NdcApplication[];
      setApplications(rows);

      const applicantIds = Array.from(new Set(rows.map((r) => r.applicant_id)));
      const hqIds = Array.from(new Set(rows.map((r) => r.headquarters_id)));
      const [profRes, hqRes] = await Promise.all([
        applicantIds.length
          ? supabase.from("profiles").select("id, full_name, email").in("id", applicantIds)
          : Promise.resolve({ data: [] as { id: string; full_name: string | null; email: string | null }[] }),
        hqIds.length
          ? supabase.from("ndc_centres").select("id, name").in("id", hqIds)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      ]);
      setNames(
        Object.fromEntries(
          ((profRes.data as { id: string; full_name: string | null; email: string | null }[] | null) || []).map(
            (p) => [p.id, p.full_name || p.email || "Member"],
          ),
        ),
      );
      setHqNames(
        Object.fromEntries(
          ((hqRes.data as { id: string; name: string }[] | null) || []).map((h) => [h.id, h.name]),
        ),
      );
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load NDC applications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const uid = profile?.id;
    if (!uid) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("ndc_centres")
        .select("id")
        .eq("operator_id", uid)
        .eq("is_headquarters", true);
      if (!cancelled) {
        setMyHqIds(new Set(((data as { id: string }[] | null) || []).map((c) => c.id)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.id]);

  const canReview = (app: NdcApplication) => canManage || myHqIds.has(app.headquarters_id);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return (
        a.proposed_name.toLowerCase().includes(term) ||
        (hqNames[a.headquarters_id] ?? "").toLowerCase().includes(term) ||
        (names[a.applicant_id] ?? "").toLowerCase().includes(term) ||
        (a.state ?? "").toLowerCase().includes(term)
      );
    });
  }, [applications, statusFilter, search, hqNames, names]);

  const summary = useMemo(
    () => ({
      pending: applications.filter((a) => a.status === "pending").length,
      approved: applications.filter((a) => a.status === "approved").length,
      rejected: applications.filter((a) => a.status === "rejected").length,
    }),
    [applications],
  );

  const review = async (app: NdcApplication, decision: "approved" | "rejected") => {
    if (!canReview(app)) {
      flash(setErrorMessage, "Only the headquarters operator for this centre, or a platform admin, can review it.");
      return;
    }
    if (
      !window.confirm(
        decision === "approved"
          ? `Approve "${app.proposed_name}" under ${hqNames[app.headquarters_id] ?? "this headquarters"}? A new NDC centre will be created.`
          : `Reject "${app.proposed_name}"?`,
      )
    )
      return;

    setBusyId(app.id);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("ndc_review_application", {
        p_application_id: app.id,
        p_decision: decision,
        p_notes: null,
      });
      if (error) throw error;
      if (!(data as any)?.success) throw new Error((data as any)?.message || "Action failed");

      await recordAuditEvent({
        action: decision === "approved" ? "NDC_APPROVE_APPLICATION" : "NDC_REJECT_APPLICATION",
        entity_type: "ndc_applications",
        entity_id: app.id,
        payload: { application_id: app.id, proposed_name: app.proposed_name, decision },
      });

      flash(setSuccessMessage, `Application "${app.proposed_name}" ${decision}.`);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to review application.");
    } finally {
      setBusyId(null);
    }
  };

  const handleExportExcel = () => {
    const dateStamp = new Date().toISOString().split("T")[0];
    const rows = filtered.map((a, idx) => ({
      "S/N": idx + 1,
      Applicant: names[a.applicant_id] ?? "—",
      "Proposed Centre": a.proposed_name,
      Headquarters: hqNames[a.headquarters_id] ?? "—",
      State: a.state || "—",
      LGA: a.lga || "—",
      Capacity: a.capacity ?? "—",
      Phone: a.phone || "—",
      Status: a.status,
      Created: formatDate(a.created_at),
    }));
    exportToExcel({
      filename: `NDC_Applications_${dateStamp}.xlsx`,
      sheets: [{ sheetName: "NDC Applications", data: rows }],
    });
    flash(setSuccessMessage, `Exported ${filtered.length} applications to Excel.`);
  };

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            NDC Applications
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Members applying to register a new NDC under a headquarters.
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
            disabled={filtered.length === 0}
            className="gap-1.5 text-xs font-semibold border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Pending", value: summary.pending, cls: "border-amber-500/30 bg-amber-500/10 text-amber-500" },
          { label: "Approved", value: summary.approved, cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
          { label: "Rejected", value: summary.rejected, cls: "border-red-500/30 bg-red-500/10 text-red-500" },
        ].map((s) => (
          <div key={s.label} className={cn("rounded-xl border px-4 py-3", s.cls)}>
            <p className="text-2xl font-bold leading-none">{s.value}</p>
            <p className="mt-1 text-[11px] font-medium">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search centre, applicant, headquarters..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-muted/40 border-border"
          />
        </div>
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as NdcApplicationStatus | "all")}>
          <SelectTrigger className="h-8 w-40 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s.value} value={s.value} className="text-xs">
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading && applications.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading applications...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
          No applications match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-4 py-3 font-medium">Proposed Centre</TableHead>
                <TableHead className="px-4 py-3 font-medium">Applicant</TableHead>
                <TableHead className="px-4 py-3 font-medium">Headquarters</TableHead>
                <TableHead className="px-4 py-3 font-medium">Location</TableHead>
                <TableHead className="px-4 py-3 font-medium">Status</TableHead>
                <TableHead className="px-4 py-3 font-medium">Created</TableHead>
                <TableHead className="px-4 py-3 text-right font-medium">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((app) => {
                const isBusy = busyId === app.id;
                const location = [app.lga, app.state].filter(Boolean).join(", ");
                return (
                  <TableRow key={app.id} className="hover:bg-muted/20">
                    <TableCell className="px-4 py-3">
                      <div className="font-medium text-foreground">{app.proposed_name}</div>
                      {app.notes && (
                        <div className="text-[11px] text-muted-foreground line-clamp-1">{app.notes}</div>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm text-foreground">
                      {names[app.applicant_id] ?? "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm text-foreground">
                      {hqNames[app.headquarters_id] ?? "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-foreground">{location || "—"}</TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge variant="outline" className={cn("text-[10px] capitalize", STATUS_BADGE[app.status])}>
                        {app.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(app.created_at)}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : app.status === "pending" ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canReview(app)}
                              title={!canReview(app) ? "Only this headquarters' operator or a platform admin can review" : undefined}
                              onClick={() => review(app, "approved")}
                              className="h-7 px-2 text-[11px] gap-1 border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canReview(app)}
                              title={!canReview(app) ? "Only this headquarters' operator or a platform admin can review" : undefined}
                              onClick={() => review(app, "rejected")}
                              className="h-7 px-2 text-[11px] gap-1 border-destructive/30 text-destructive hover:bg-destructive/10"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </Button>
                          </>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Reviewed</span>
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
        Showing <span className="font-semibold text-foreground">{filtered.length}</span> of{" "}
        <span className="font-semibold text-foreground">{applications.length}</span> applications.
      </p>
    </div>
  );
}
