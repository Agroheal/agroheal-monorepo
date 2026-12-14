import { useEffect, useState } from "react";
import { Loader2, Percent, Save } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/components/admin/StatusBanner";
import { MARGIN_BUCKET_LABELS, type MarginBucket } from "@shared";
import { cn } from "@/lib/utils";

const BUCKETS: MarginBucket[] = ["ndc", "company", "matrix", "ecosystem"];

/**
 * Admin-entered split of the marketplace margin (marketplace price − supplier
 * price). Applied when a buyer pays an order's balance. Whatever is not
 * assigned is recorded as "unallocated".
 */
export default function MarginSettingsCard() {
  const [values, setValues] = useState<Record<MarginBucket, string>>({
    ndc: "",
    company: "",
    matrix: "",
    ecosystem: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from("marketplace_margin_config").select("bucket, percent");
    if (err) {
      setError(err.message);
    } else {
      const next = { ndc: "0", company: "0", matrix: "0", ecosystem: "0" } as Record<MarginBucket, string>;
      (data || []).forEach((r: { bucket: MarginBucket; percent: number }) => {
        next[r.bucket] = String(r.percent);
      });
      setValues(next);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const total = BUCKETS.reduce((sum, b) => sum + (Number(values[b]) || 0), 0);
  const unallocated = Math.max(0, 100 - total);

  const save = async () => {
    setError("");
    setSuccess("");
    if (total > 100) {
      setError("The categories add up to more than 100%.");
      return;
    }
    const payload = Object.fromEntries(BUCKETS.map((b) => [b, Number(values[b]) || 0]));
    setSaving(true);
    try {
      const { data, error: err } = await supabase.rpc("marketplace_set_margin_config", { p_config: payload });
      if (err) throw err;
      if (!data?.success) throw new Error(data?.message || "Could not save.");
      await recordAuditEvent({
        action: "MARKETPLACE_MARGIN_CONFIG_UPDATED",
        entity_type: "marketplace_margin_config",
        entity_id: "marketplace",
        payload,
      });
      setSuccess("Margin split saved. It applies to balances paid from now on.");
      setTimeout(() => setSuccess(""), 4500);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
          <Percent className="h-4 w-4 text-primary" /> Margin split
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          How the margin (marketplace price − supplier price) is shared when a buyer pays the balance. The NDC share
          goes to the operator's wallet; the others are recorded for the company.
        </p>
      </div>

      <StatusBanner variant="success" message={success} />
      <StatusBanner variant="error" message={error} />

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </div>
      ) : (
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            {BUCKETS.map((b) => (
              <div key={b} className="space-y-1">
                <Label htmlFor={`margin-${b}`} className="text-[11px]">
                  {MARGIN_BUCKET_LABELS[b]} (%)
                </Label>
                <Input
                  id={`margin-${b}`}
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={values[b]}
                  onChange={(e) => setValues((v) => ({ ...v, [b]: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <div className="text-xs">
              <div className={cn("font-semibold", total > 100 ? "text-destructive" : "text-foreground")}>
                Total {total}%
              </div>
              <div className="text-muted-foreground">Unallocated {unallocated}%</div>
            </div>
            <Button type="button" size="sm" onClick={save} disabled={saving || total > 100} className="gap-1.5 text-xs">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
