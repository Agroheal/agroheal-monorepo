import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Building2, CheckCircle2, Clock, XCircle } from "lucide-react";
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
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabaseClient";
import apiClient from "@/lib/apiClient";
import { showToast } from "@/components/ui/ToastComponent";
import {
  NIGERIA_STATES,
  getLgasForState,
  type NdcApplication,
  type NdcCentre,
} from "@shared";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const textareaClass =
  "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

const EMPTY_FORM = {
  headquarters_id: "",
  name: "",
  state: "",
  lga: "",
  address: "",
  capacity: "",
  phone: "",
  notes: "",
};

const STATUS_META: Record<
  NdcApplication["status"],
  { label: string; className: string; icon: typeof Clock }
> = {
  pending: { label: "Pending review", className: "border-amber-500/40 bg-amber-500/10 text-amber-700", icon: Clock },
  approved: { label: "Approved", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700", icon: CheckCircle2 },
  rejected: { label: "Rejected", className: "border-red-500/40 bg-red-500/10 text-red-700", icon: XCircle },
};

export default function BecomeNdc() {
  const { user, profile } = useAuth();
  const userId = profile?.id ?? user?.id;

  const [form, setForm] = useState(EMPTY_FORM);
  const [hqs, setHqs] = useState<NdcCentre[]>([]);
  const [applications, setApplications] = useState<NdcApplication[]>([]);
  const [hqNames, setHqNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadHqs = useCallback(async () => {
    const { data } = await supabase
      .from("ndc_centres")
      .select("*")
      .eq("is_headquarters", true)
      .eq("status", "active")
      .order("name", { ascending: true });
    const rows = (data as NdcCentre[] | null) || [];
    setHqs(rows);
    setHqNames(Object.fromEntries(rows.map((h) => [h.id, h.name])));
  }, []);

  const loadApplications = useCallback(async () => {
    if (!userId) {
      setApplications([]);
      return;
    }
    const { data } = await supabase
      .from("ndc_applications")
      .select("*")
      .eq("applicant_id", userId)
      .order("created_at", { ascending: false });
    setApplications((data as NdcApplication[] | null) || []);
  }, [userId]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      await Promise.all([loadHqs(), loadApplications()]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [loadHqs, loadApplications]);

  const lgaOptions = useMemo(() => getLgasForState(form.state), [form.state]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) {
      showToast({
        title: "Sign in required",
        description: "Please sign in to apply to register an NDC.",
        variant: "error",
      });
      return;
    }
    if (!form.headquarters_id) {
      showToast({ title: "Select a headquarters", description: "Choose the headquarters you are registering under.", variant: "warning" });
      return;
    }
    if (!form.name.trim()) {
      showToast({ title: "Centre name required", description: "Enter a name for your NDC.", variant: "warning" });
      return;
    }

    setSaving(true);
    try {
      await apiClient.marketplace.submitNdcApplication({
        headquartersId: form.headquarters_id,
        name: form.name.trim(),
        state: form.state || null,
        lga: form.lga || null,
        address: form.address || null,
        capacity: form.capacity.trim() ? Number(form.capacity) : null,
        phone: form.phone || null,
        notes: form.notes || null,
      });
      showToast({
        title: "Application submitted",
        description: "Your chosen headquarters will review your application.",
        variant: "success",
      });
      setForm(EMPTY_FORM);
      await loadApplications();
    } catch (err: any) {
      showToast({
        title: "Could not submit application",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-24 pb-16 md:pt-28">
      <div className="mx-auto max-w-3xl space-y-6 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Building2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">Become an NDC</h1>
            <p className="text-sm text-gray-500">
              Register a Neighbourhood Distribution Centre under a headquarters.
            </p>
          </div>
        </div>

        {!userId ? (
          <Card className="rounded-2xl border-gray-200">
            <CardHeader>
              <CardTitle className="text-base">Sign in to apply</CardTitle>
              <CardDescription>
                You must be a registered member to apply to register an NDC.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
                <Link to="/signin">Sign in</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card className="rounded-2xl border-gray-200">
              <CardHeader>
                <CardTitle className="text-base">Registration details</CardTitle>
                <CardDescription>
                  Your application is sent to the headquarters you select for approval.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="headquarters_id">
                      Headquarters <span className="text-red-500">*</span>
                    </Label>
                    <select
                      id="headquarters_id"
                      className={selectClass}
                      value={form.headquarters_id}
                      onChange={(e) => setForm((p) => ({ ...p, headquarters_id: e.target.value }))}
                      disabled={loading && hqs.length === 0}
                    >
                      <option value="">Select a headquarters</option>
                      {hqs.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                          {h.state ? ` — ${h.state}` : ""}
                        </option>
                      ))}
                    </select>
                    {!loading && hqs.length === 0 && (
                      <p className="text-xs text-amber-600">
                        No headquarters are available yet. Please check back soon.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="name">
                      Centre name <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="name"
                      value={form.name}
                      onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="e.g. Ikeja Neighbourhood Distribution Centre"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="state">State</Label>
                      <select
                        id="state"
                        className={selectClass}
                        value={form.state}
                        onChange={(e) => setForm((p) => ({ ...p, state: e.target.value, lga: "" }))}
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
                      <Label htmlFor="lga">LGA</Label>
                      <select
                        id="lga"
                        className={selectClass}
                        value={form.lga}
                        onChange={(e) => setForm((p) => ({ ...p, lga: e.target.value }))}
                        disabled={!form.state}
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
                    <Label htmlFor="address">Address</Label>
                    <Input
                      id="address"
                      value={form.address}
                      onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Street address of the centre"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="capacity">Capacity</Label>
                      <Input
                        id="capacity"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={form.capacity}
                        onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))}
                        placeholder="e.g. 500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="phone">Phone</Label>
                      <Input
                        id="phone"
                        value={form.phone}
                        onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                        placeholder="Contact number"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="notes">Notes</Label>
                    <textarea
                      id="notes"
                      rows={3}
                      className={textareaClass}
                      value={form.notes}
                      onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="Anything the headquarters should know."
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={saving || hqs.length === 0}
                    className="w-full bg-emerald-600 hover:bg-emerald-700"
                  >
                    {saving ? "Submitting..." : "Submit application"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-gray-200">
              <CardHeader>
                <CardTitle className="text-base">Your applications</CardTitle>
              </CardHeader>
              <CardContent>
                {applications.length === 0 ? (
                  <p className="text-sm text-gray-500">You have not submitted any applications yet.</p>
                ) : (
                  <div className="space-y-3">
                    {applications.map((app) => {
                      const meta = STATUS_META[app.status];
                      const Icon = meta.icon;
                      return (
                        <div
                          key={app.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50 px-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-900">{app.proposed_name}</p>
                            <p className="text-xs text-gray-500">
                              Headquarters: {hqNames[app.headquarters_id] ?? "—"}
                              {app.state ? ` · ${app.state}` : ""}
                            </p>
                          </div>
                          <Badge variant="outline" className={`gap-1 ${meta.className}`}>
                            <Icon className="h-3 w-3" />
                            {meta.label}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
