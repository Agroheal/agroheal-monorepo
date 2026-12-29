import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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
  applicant_name: "",
  applicant_email: "",
  password: "",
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
  pending: { label: "In process", className: "border-amber-500/40 bg-amber-500/10 text-amber-700", icon: Clock },
  approved: { label: "Approved", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700", icon: CheckCircle2 },
  rejected: { label: "Rejected", className: "border-red-500/40 bg-red-500/10 text-red-700", icon: XCircle },
};

interface StatusRow {
  id: string;
  proposed_name: string;
  status: NdcApplication["status"];
  headquarters_name: string | null;
  state: string | null;
  created_at: string;
}

export default function BecomeNdc() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [hqs, setHqs] = useState<NdcCentre[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [lookupEmail, setLookupEmail] = useState("");
  const [lookupPassword, setLookupPassword] = useState("");
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<StatusRow[] | null>(null);

  const loadHqs = useCallback(async () => {
    const { data } = await supabase
      .from("ndc_centres")
      .select("*")
      .eq("is_headquarters", true)
      .eq("status", "active")
      .order("name", { ascending: true });
    setHqs((data as NdcCentre[] | null) || []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      await loadHqs();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [loadHqs]);

  const lgaOptions = useMemo(() => getLgasForState(form.state), [form.state]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.applicant_name.trim()) {
      showToast({ title: "Name required", description: "Enter your full name.", variant: "warning" });
      return;
    }
    if (!form.applicant_email.trim() || !form.applicant_email.includes("@")) {
      showToast({ title: "Valid email required", description: "This email will be your login.", variant: "warning" });
      return;
    }
    if (form.password.length < 8) {
      showToast({ title: "Password too short", description: "Use at least 8 characters.", variant: "warning" });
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
        applicantName: form.applicant_name.trim(),
        applicantEmail: form.applicant_email.trim(),
        password: form.password,
        state: form.state || null,
        lga: form.lga || null,
        address: form.address || null,
        capacity: form.capacity.trim() ? Number(form.capacity) : null,
        phone: form.phone || null,
        notes: form.notes || null,
      });
      showToast({
        title: "Application received",
        description: "Your registration is in process. You can sign in once it is approved.",
        variant: "success",
      });
      // Show the applicant their new application right away.
      setLookupEmail(form.applicant_email.trim());
      setLookupPassword(form.password);
      await runLookup(form.applicant_email.trim(), form.password);
      setForm(EMPTY_FORM);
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

  const runLookup = async (email: string, password: string) => {
    setChecking(true);
    try {
      const res = await apiClient.marketplace.lookupNdcApplications(email, password);
      setResults((res.applications as StatusRow[]) || []);
    } catch (err: any) {
      showToast({ title: "Could not check status", description: err?.message, variant: "error" });
    } finally {
      setChecking(false);
    }
  };

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    if (!lookupEmail.trim() || !lookupPassword) {
      showToast({ title: "Enter your email and password", variant: "warning" });
      return;
    }
    await runLookup(lookupEmail.trim(), lookupPassword);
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

        <Card className="rounded-2xl border-gray-200">
          <CardHeader>
            <CardTitle className="text-base">Registration details</CardTitle>
            <CardDescription>
              Anyone can apply. The email and password you enter below are the ones you will use to sign in once your registration is approved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="applicant_name">
                    Full name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="applicant_name"
                    value={form.applicant_name}
                    onChange={(e) => setForm((p) => ({ ...p, applicant_name: e.target.value }))}
                    placeholder="Your full name"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="applicant_email">
                    Email <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="applicant_email"
                    type="email"
                    value={form.applicant_email}
                    onChange={(e) => setForm((p) => ({ ...p, applicant_email: e.target.value }))}
                    placeholder="you@example.com"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">
                  Password <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="password"
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="At least 8 characters"
                  required
                />
                <p className="text-xs text-gray-500">This password will be your login password.</p>
              </div>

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
                  NDC name <span className="text-red-500">*</span>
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
            <CardTitle className="text-base">Check your application status</CardTitle>
            <CardDescription>
              Already applied? Enter the email and password you registered with.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleLookup} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input
                type="email"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="Email"
              />
              <Input
                type="password"
                value={lookupPassword}
                onChange={(e) => setLookupPassword(e.target.value)}
                placeholder="Password"
              />
              <Button type="submit" variant="outline" disabled={checking}>
                {checking ? "Checking..." : "Check"}
              </Button>
            </form>

            {results !== null &&
              (results.length === 0 ? (
                <p className="text-sm text-gray-500">No applications found for those details.</p>
              ) : (
                <div className="space-y-3">
                  {results.map((app) => {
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
                            Headquarters: {app.headquarters_name ?? "—"}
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
              ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
