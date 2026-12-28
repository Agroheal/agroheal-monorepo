import { useEffect, useState } from "react";
import { Building2, MapPin, Package, User } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { Badge } from "@/components/ui/badge";
import type { NdcCentre } from "@shared";
import { useNdc } from "./NdcContext";

function CentreCard({
  centre,
  operatorName,
  isParent,
}: {
  centre: NdcCentre;
  operatorName?: string | null;
  isParent?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Building2 className="h-5 w-5" />
          </span>
          <div>
            <p className="font-semibold leading-tight text-gray-900">{centre.name}</p>
            <p className="text-xs text-gray-400">/{centre.slug}</p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={
            centre.is_headquarters
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
              : "border-sky-500/40 bg-sky-500/10 text-sky-700"
          }
        >
          {centre.is_headquarters ? "Headquarters" : "Sub-centre"}
        </Badge>
      </div>

      <div className="mt-3 space-y-1.5 text-sm text-gray-600">
        <p className="flex items-center gap-2">
          <MapPin className="h-3.5 w-3.5 text-gray-400" />
          {[centre.lga, centre.state].filter(Boolean).join(", ") || "Location not set"}
          {centre.address ? ` · ${centre.address}` : ""}
        </p>
        <p className="flex items-center gap-2">
          <Package className="h-3.5 w-3.5 text-gray-400" />
          Capacity: {centre.capacity ?? "—"}
        </p>
        <p className="flex items-center gap-2">
          <User className="h-3.5 w-3.5 text-gray-400" />
          Operator:{" "}
          {isParent ? "You" : operatorName || (centre.operator_id ? "Assigned" : "Unassigned")}
        </p>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <Badge
          variant="outline"
          className={
            centre.status === "active"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
              : "border-gray-300 bg-gray-100 text-gray-600"
          }
        >
          {centre.status}
        </Badge>
        <span className="text-xs text-gray-400">Added {new Date(centre.created_at).toLocaleDateString("en-NG")}</span>
      </div>
    </div>
  );
}

export default function NdcCentres() {
  const { selectedCentre, isHeadquarters, subCentres } = useNdc();
  const [names, setNames] = useState<Record<string, string>>({});
  const [parentHq, setParentHq] = useState<NdcCentre | null>(null);

  // Operator names for the centres we can see.
  useEffect(() => {
    const ids = Array.from(
      new Set(
        [selectedCentre, ...subCentres]
          .filter((c): c is NdcCentre => !!c && !!c.operator_id)
          .map((c) => c.operator_id as string),
      ),
    );
    if (!ids.length) {
      setNames({});
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
      if (cancelled) return;
      setNames(
        Object.fromEntries(
          ((data as { id: string; full_name: string | null; email: string | null }[] | null) || []).map((p) => [
            p.id,
            p.full_name || p.email || "Member",
          ]),
        ),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedCentre, subCentres]);

  // A sub-centre's parent headquarters (for its profile card).
  useEffect(() => {
    if (isHeadquarters || !selectedCentre?.headquarters_id) {
      setParentHq(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("ndc_centres")
        .select("*")
        .eq("id", selectedCentre.headquarters_id)
        .maybeSingle();
      if (!cancelled) setParentHq((data as NdcCentre | null) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [isHeadquarters, selectedCentre]);

  if (!selectedCentre) return null;

  const operatorName = selectedCentre.operator_id ? names[selectedCentre.operator_id] : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-gray-900">Centres</h1>
        <p className="text-sm text-gray-500">
          {isHeadquarters
            ? "Your headquarters and every centre registered under it."
            : "Your centre details."}
        </p>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-gray-900">
          {isHeadquarters ? "Your headquarters" : "Your centre"}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <CentreCard centre={selectedCentre} isParent />
        </div>
      </div>

      {isHeadquarters && (
        <div>
          <h2 className="mb-3 text-sm font-semibold text-gray-900">
            Centres under this headquarters
            <span className="ml-2 text-xs font-normal text-gray-400">({subCentres.length})</span>
          </h2>
          {subCentres.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-gray-900">No centres yet</p>
              <p className="mt-1 text-xs text-gray-500">
                Centres you approve will appear here.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {subCentres.map((c) => (
                <CentreCard key={c.id} centre={c} operatorName={c.operator_id ? names[c.operator_id] : null} />
              ))}
            </div>
          )}
        </div>
      )}

      {!isHeadquarters && parentHq && (
        <div>
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Part of</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <CentreCard centre={parentHq} operatorName={parentHq.operator_id ? names[parentHq.operator_id] : null} />
          </div>
        </div>
      )}

      <p className="text-xs text-gray-400">
        Contact the platform admin to change a centre's details or operator.
        {!isHeadquarters && operatorName ? ` You are the operator of this centre.` : ""}
      </p>
    </div>
  );
}
