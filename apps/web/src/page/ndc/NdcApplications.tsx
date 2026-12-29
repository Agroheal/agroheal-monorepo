import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { Badge } from "@/components/ui/badge";
import type { NdcApplication } from "@shared";
import { useNdc } from "./NdcContext";

interface ApplicantLabel {
  name: string;
  email: string;
}

const STATUS_BADGE: Record<NdcApplication["status"], string> = {
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-700",
  approved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
  rejected: "border-red-500/40 bg-red-500/10 text-red-700",
};

const STATUS_LABEL: Record<NdcApplication["status"], string> = {
  pending: "In process",
  approved: "Approved",
  rejected: "Rejected",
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

    const ids = Array.from(new Set(rows.map((r) => r.applicant_id).filter(Boolean) as string[]));
    if (ids.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", ids);
      setLabels(
        Object.fromEntries(
          ((profs as { id: string; full_name: string | null; email: string | null }[] | null) || []).map(
            (p) => [p.id, { name: p.full_name || "Applicant", email: p.email || "—" }],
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

  if (!isHeadquarters) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <ClipboardList className="h-6 w-6" />
        </div>
        <h3 className="text-sm font-semibold text-gray-900">Headquarters only</h3>
        <p className="mt-1 max-w-sm text-xs text-gray-500">
          Applications to register centres are listed here for headquarters that have centres under them.
        </p>
      </div>
    );
  }

  const applicantLabel = (app: NdcApplication) => {
    const name = app.applicant_name || (app.applicant_id ? labels[app.applicant_id]?.name : null);
    const email = app.applicant_email || (app.applicant_id ? labels[app.applicant_id]?.email : null);
    return { name: name || "Applicant", email: email && email !== "—" ? email : null };
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-gray-900">Applications</h1>
        <p className="text-sm text-gray-500">
          People who applied to register a centre under {selectedCentre?.name ?? "this headquarters"}.
          These are reviewed by the platform administrators.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading applications…
        </div>
      ) : applications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-gray-900">No applications yet</p>
          <p className="mt-1 text-xs text-gray-500">New applications will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {applications.map((app) => {
            const l = applicantLabel(app);
            return (
              <div key={app.id} className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900">{app.proposed_name}</p>
                    <p className="text-xs text-gray-500">
                      Applicant: {l.name}
                      {l.email ? ` · ${l.email}` : ""}
                      {app.phone ? ` · ${app.phone}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {[app.lga, app.state].filter(Boolean).join(", ")}
                      {app.capacity ? ` · capacity ${app.capacity}` : ""}
                    </p>
                    {app.address && <p className="mt-0.5 text-xs text-gray-500">{app.address}</p>}
                    {app.notes && <p className="mt-1 text-xs italic text-gray-500">“{app.notes}”</p>}
                    <p className="mt-1 text-xs text-gray-400">
                      {app.status === "pending"
                        ? "Awaiting platform admin review."
                        : `Reviewed ${formatDate(app.reviewed_at ?? app.updated_at)}`}
                    </p>
                  </div>
                  <Badge variant="outline" className={STATUS_BADGE[app.status]}>
                    {STATUS_LABEL[app.status]}
                  </Badge>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
