import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import {
  NIGERIA_STATES,
  STALL_TYPE_LABELS,
  getLgasForState,
  type MarketplaceStall,
  type StallType,
} from "@shared";
import { STALL_BIO_MAX, errorMessage, selectClass, slugify, textareaClass } from "./stallHelpers";
import CharCounter from "./CharCounter";

const STALL_TYPES = Object.keys(STALL_TYPE_LABELS) as StallType[];

function fromStall(s: MarketplaceStall) {
  return {
    display_name: s.display_name ?? "",
    stall_type: s.stall_type,
    state: s.state ?? "",
    lga: s.lga ?? "",
    address: s.address ?? "",
    bio: s.bio ?? "",
  };
}

export default function StallDetailsCard({ stall }: { stall: MarketplaceStall }) {
  const { saveStall } = useMarketplaceStore();
  const [form, setForm] = useState(() => fromStall(stall));
  const [saving, setSaving] = useState(false);


  const lgaOptions = useMemo(() => getLgasForState(form.state), [form.state]);
  const dirty = JSON.stringify(form) !== JSON.stringify(fromStall(stall));

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.display_name.trim()) {
      showToast({ title: "Your stall needs a name", variant: "warning" });
      return;
    }
    setSaving(true);
    try {
      await saveStall({
        id: stall.id,
        owner_id: stall.owner_id,
        display_name: form.display_name.trim(),
        slug: slugify(form.display_name),
        stall_type: form.stall_type,
        state: form.state || null,
        lga: form.lga || null,
        address: form.address.trim() || null,
        bio: form.bio.trim() || null,
      });
      showToast({ title: "Stall details saved", variant: "success" });
    } catch (err) {
      showToast({
        title: "Could not save stall details",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-2xl border-gray-200">
      <CardHeader>
        <CardTitle className="text-base">Stall details</CardTitle>
        <CardDescription>
          Buyers see your stall name, location and description. AgroHeal uses your address
          when verifying your stall.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="s-name">Stall name *</Label>
              <Input
                id="s-name"
                value={form.display_name}
                onChange={(e) => setForm((p) => ({ ...p, display_name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-type">What kind of seller are you?</Label>
              <select
                id="s-type"
                className={selectClass}
                value={form.stall_type}
                onChange={(e) => setForm((p) => ({ ...p, stall_type: e.target.value as StallType }))}
              >
                {STALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {STALL_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-state">State</Label>
              <select
                id="s-state"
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
              <Label htmlFor="s-lga">LGA</Label>
              <select
                id="s-lga"
                className={selectClass}
                value={form.lga}
                onChange={(e) => setForm((p) => ({ ...p, lga: e.target.value }))}
                disabled={!form.state}
              >
                <option value="">{form.state ? "Select LGA" : "Choose a state first"}</option>
                {lgaOptions.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="s-address">Farm or business address</Label>
              <Input
                id="s-address"
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="s-bio">About your stall</Label>
              <textarea
                id="s-bio"
                rows={3}
                maxLength={STALL_BIO_MAX}
                className={textareaClass}
                value={form.bio}
                onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value.slice(0, STALL_BIO_MAX) }))}
                placeholder="What you grow or make, and how."
              />
              <CharCounter value={form.bio} max={STALL_BIO_MAX} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              type="submit"
              disabled={saving || !dirty}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {saving ? "Saving…" : "Save stall details"}
            </Button>
            {dirty && !saving && <span className="text-xs text-amber-700">You have unsaved changes.</span>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
