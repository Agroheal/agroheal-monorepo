import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardList, Loader2, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { NdcApplication } from "@shared";
import { useNdc } from "./NdcContext";

interface ApplicantLabel {
  name: string;
  email: string;
  phone: string | null;
}

const STATUS_BADGE: Record<NdcApplication["status"], string> = {
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-700",
  approved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
  rejected: "border-red-500/40 bg-red-500/10 text-red-700",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function NdcApplications() {
  const { selectedCentre, isHeadquarters } = useNdc();

  const [applications, setApplications] = useState<NdcApplication[]>([]);
  const [labels, setLabels] = useState<Record<string, ApplicantLabel>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!selectedCentre) return;
    setLoading(true);
    const { data } = await supabase
      .from("ndc_applications")
      .select("*")
      .eq("headquarters_id", selectedCentre.id)
      .order("created_at", { ascending: false });
    const rows = (data as NdcApplication[] | null) || [];
    setApplications(rows);

    const ids = Array.from(new Set(rows.map((r) => r.applicant_id)));
    if (ids.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name, email, phone")
        .in("id", ids);
      setLabels(
        Object.fromEntries(
          ((profs as { id: string; full_name: string | null; email: string | null; phone: string | null }[] | null) || []).map(
            (p) => [p.id, { name: p.full_name || "Member", email: p.email || "—", phone: p.phone }],
          ),
        ),
      );
    } else {
      setLabels({});
    }
    setLoading(false);
  }, [selectedCentre]);

  useEffect(() => {
    load();
  }, [load]);

  const review = async (app: NdcApplication, decision: "approved" | "rejected") => {
    let note: string | undefined;
    if (decision === "rejected") {
      const reason = window.prompt(`Why is "${app.proposed_name}" rejected?`);
      if (reason === null) return;
      note = reason.trim() || undefined;
    } else if (!window.confirm(`Approve "${app.proposed_name}" as an NDC under your headquarters?`)) {
      return;
    }
    setBusyId(app.id);
    try {
      await apiClient.marketplace.reviewNdcApplication(app.id, decision, note);
      showToast({
        title: decision === "approved" ? "Application approved" : "Application rejected",
        description:
          decision === "approved"
            ? "The centre has been created and assigned to the applicant."
            : "The applicant has been notified.",
        variant: "success",
      });
      await load();
    } catch (err: any) {
      showToast({ title: "Could not review application", description: err?.message, variant: "error" });
    } finally {
      setBusyId(null);
    }
  };

  if (!isHeadquarters) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <ClipboardList className="h-6 w-6" />
        </div>
        <h3 className="text-sm font-semibold text-gray-900">Headquarters only</h3>
        <p className="mt-1 max-w-sm text-xs text-gray-500">
          Applications to register centres are reviewed by the headquarters they apply under.
        </p>
      </div>
    );
  }

  const pending = applications.filter((a) => a.status === "pending");
  const reviewed = applications.filter((a) => a.status !== "pending");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">Applications</h1>
          <p className="text-sm text-gray-500">
            People who applied to register a centre under {selectedCentre?.name ?? "this headquarters"}.
          </p>
        </div>
        {!loading && (
          <Badge
            variant="outline"
            className={
              pending.length
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700"
                : "border-gray-300 bg-gray-100 text-gray-600"
            }
          >
            {pending.length} pending
          </Badge>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading applications…
        </div>
      ) : pending.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-gray-900">No pending applications</p>
          <p className="mt-1 text-xs text-gray-500">New applications will appear here for your review.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pending.map((app) => {
            const l = labels[app.applicant_id];
            return (
              <div key={app.id} className="rounded-2xl border border-emerald-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900">{app.proposed_name}</p>
                    <p className="text-xs text-gray-500">
                      Applicant: {l?.name ?? "Member"}
                      {l?.email && l.email !== "—" ? ` · ${l.email}` : ""}
                      {app.phone ? ` · ${app.phone}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {[app.lga, app.state].filter(Boolean).join(", ")}
                      {app.capacity ? ` · capacity ${app.capacity}` : ""}
                    </p>
                    {app.address && <p className="mt-0.5 text-xs text-gray-500">{app.address}</p>}
                    {app.notes && <p className="mt-1 text-xs italic text-gray-500">“{app.notes}”</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="bg-emerald-600 hover:bg-emerald-700"
                      disabled={busyId === app.id}
                      onClick={() => review(app, "approved")}
                    >
                      {busyId === app.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600"
                      disabled={busyId === app.id}
                      onClick={() => review(app, "rejected")}
                    >
                      <XCircle className="h-4 w-4" />
                      Reject
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {reviewed.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Reviewed</h2>
          <div className="space-y-2">
            {reviewed.map((app) => (
              <div
                key={app.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">{app.proposed_name}</p>
                  <p className="text-xs text-gray-500">
                    {labels[app.applicant_id]?.name ?? "Member"} · {formatDate(app.reviewed_at ?? app.updated_at)}
                  </p>
                </div>
                <Badge variant="outline" className={STATUS_BADGE[app.status]}>
                  {app.status}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
