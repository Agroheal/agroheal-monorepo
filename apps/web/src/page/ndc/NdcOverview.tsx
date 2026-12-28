import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, ClipboardList, MapPin, Package } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { Badge } from "@/components/ui/badge";
import { useNdc } from "./NdcContext";

function KpiTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "amber" | "violet" | "emerald" | "sky";
}) {
  const tones = {
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    violet: "border-violet-200 bg-violet-50 text-violet-800",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
    sky: "border-sky-200 bg-sky-50 text-sky-800",
  }[tone];
  return (
    <div className={`rounded-2xl border p-4 ${tones}`}>
      <p className="text-2xl font-bold leading-none">{value}</p>
      <p className="mt-1.5 text-xs font-medium">{label}</p>
    </div>
  );
}

export default function NdcOverview() {
  const { profile } = useAuth();
  const { selectedCentre, isHeadquarters, subCentres } = useNdc();
  const { ndcOrders, fetchNdcOrders } = useMarketplaceStore();
  const [pendingApps, setPendingApps] = useState(0);
  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchNdcOrders(userId);
  }, [userId, fetchNdcOrders]);

  useEffect(() => {
    if (!isHeadquarters || !selectedCentre) {
      setPendingApps(0);
      return;
    }
    let cancelled = false;
    (async () => {
      const { count } = await supabase
        .from("ndc_applications")
        .select("id", { count: "exact", head: true })
        .eq("headquarters_id", selectedCentre.id)
        .eq("status", "pending");
      if (!cancelled) setPendingApps(count ?? 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [isHeadquarters, selectedCentre]);

  const centreOrders = useMemo(
    () => ndcOrders.filter((o) => o.ndc_id === selectedCentre?.id),
    [ndcOrders, selectedCentre],
  );

  const counts = useMemo(
    () => ({
      verify: centreOrders.filter((o) => o.status === "paid").length,
      waiting: centreOrders.filter((o) => o.status === "delivered" || o.status === "disputed").length,
      collect: centreOrders.filter((o) => o.status === "completed").length,
    }),
    [centreOrders],
  );

  if (!selectedCentre) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-emerald-600 to-teal-700 p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
              <Building2 className="h-6 w-6" />
            </span>
            <div>
              <p className="text-lg font-bold leading-tight">{selectedCentre.name}</p>
              <p className="flex items-center gap-1.5 text-sm text-white/80">
                <MapPin className="h-3.5 w-3.5" />
                {[selectedCentre.lga, selectedCentre.state].filter(Boolean).join(", ") || "Location not set"}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="border-white/40 bg-white/10 text-white">
            {isHeadquarters ? "Headquarters" : "Sub-centre"}
          </Badge>
        </div>
      </div>

      {isHeadquarters && pendingApps > 0 && (
        <Link
          to="/ndc/applications"
          className="group flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 transition-colors hover:border-amber-300 hover:bg-amber-100/70"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <ClipboardList className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-semibold text-amber-900">
                {pendingApps} application{pendingApps === 1 ? "" : "s"} waiting for your approval
              </span>
              <span className="block text-xs text-amber-700">
                Members who applied to register a centre under {selectedCentre.name}.
              </span>
            </span>
          </span>
          <span className="flex items-center gap-1 text-sm font-semibold text-amber-800">
            Review
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Orders at this centre</h2>
        <div className="grid grid-cols-3 gap-3">
          <KpiTile label="To verify" value={counts.verify} tone="amber" />
          <KpiTile label="Awaiting balance" value={counts.waiting} tone="violet" />
          <KpiTile label="Ready for collection" value={counts.collect} tone="emerald" />
        </div>
      </section>

      {isHeadquarters && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Headquarters</h2>
          <div className="grid grid-cols-2 gap-3">
            <KpiTile label="Centres under you" value={subCentres.length} tone="sky" />
            <KpiTile label="Pending applications" value={pendingApps} tone="amber" />
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Quick actions</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            to="/ndc/orders"
            className="group flex items-center justify-between rounded-2xl border border-gray-200 bg-white p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
          >
            <span className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Package className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-gray-900">Go to Orders</span>
                <span className="block text-xs text-gray-500">Verify receipts and set delivery fees</span>
              </span>
            </span>
            <ArrowRight className="h-4 w-4 text-gray-300 group-hover:text-emerald-500" />
          </Link>

          {isHeadquarters && (
            <Link
              to="/ndc/applications"
              className="group flex items-center justify-between rounded-2xl border border-gray-200 bg-white p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-gray-900">Review applications</span>
                  <span className="block text-xs text-gray-500">
                    {pendingApps > 0 ? `${pendingApps} waiting for your approval` : "No pending applications"}
                  </span>
                </span>
              </span>
              <ArrowRight className="h-4 w-4 text-gray-300 group-hover:text-emerald-500" />
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
