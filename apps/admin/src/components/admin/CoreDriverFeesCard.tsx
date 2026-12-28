import { useEffect, useState } from "react";
import { Coins, Lock, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/lib/supabaseClient";
import { formatNaira } from "@shared/businessRules";
import {
  CORE_DRIVER_FEES_CONFIG_KEY,
  DEFAULT_CORE_DRIVER_FEES,
  parseCoreDriverFees,
  type CoreDriverFeeEntry,
} from "@shared";

interface Props {
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

/** A locked row always resolves to ₦100 (the super admin). */
const LOCKED_AMOUNT = 100;

export function CoreDriverFeesCard({ onSuccess, onError }: Props) {
  const [participants, setParticipants] = useState<CoreDriverFeeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canManage, setCanManage] = useState(false);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("role, can_manage_system_configs")
          .eq("id", user.id)
          .maybeSingle();
        setCanManage(prof?.role === "super_admin" || prof?.can_manage_system_configs === true);
      }

      const { data, error } = await supabase
        .from("system_configs")
        .select("value")
        .eq("key", CORE_DRIVER_FEES_CONFIG_KEY)
        .maybeSingle();
      if (error) throw error;
      setParticipants(data?.value ? parseCoreDriverFees(data.value) : DEFAULT_CORE_DRIVER_FEES);
    } catch (err: any) {
      onError(err.message || "Failed to load Core Driver fees");
      setParticipants(DEFAULT_CORE_DRIVER_FEES);
    } finally {
      setLoading(false);
    }
  }

  function setAmount(id: string, raw: string) {
    const amount = Math.max(0, Number(raw) || 0);
    setParticipants((prev) => prev.map((p) => (p.id === id ? { ...p, amount } : p)));
  }

  async function handleSave() {
    setSaving(true);
    try {
      // Locked rows (the super admin) always resolve to ₦100.
      const payload = {
        participants: participants.map((p) => (p.locked ? { ...p, amount: LOCKED_AMOUNT } : p)),
      };
      const { error } = await supabase
        .from("system_configs")
        .upsert({ key: CORE_DRIVER_FEES_CONFIG_KEY, value: payload }, { onConflict: "key" });
      if (error) throw error;
      setParticipants(payload.participants);
      onSuccess("Core Driver fees saved. New fees apply to future activations.");
    } catch (err: any) {
      onError(err.message || "Failed to save Core Driver fees");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-border/60 bg-card/60 backdrop-blur-sm">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <div className="flex items-center gap-2.5">
            <Coins className="h-5 w-5 text-emerald-400" />
            <CardTitle className="text-lg">Core Driver Growth Pool Fees</CardTitle>
            {canManage ? (
              <Badge className="bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 border-emerald-500/30">
                <ShieldCheck className="mr-1 h-3 w-3" /> Configurable
              </Badge>
            ) : (
              <Badge variant="outline" className="text-amber-400 border-amber-500/30">
                <Lock className="mr-1 h-3 w-3" /> Read-Only (Protected)
              </Badge>
            )}
          </div>
          <CardDescription className="text-xs text-muted-foreground mt-1">
            The per-activation fee each Core Driver earns. This is the single source of truth for both this screen and
            the payout engine. The super admin is locked at ₦100.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading || saving}
            className="text-xs h-8"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reload
          </Button>
          {canManage && (
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || loading}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs h-8"
            >
              <Save className="mr-1.5 h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Fees"}
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-2">
        {loading ? (
          <div className="flex items-center justify-center p-8 text-sm text-muted-foreground">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading Core Driver fees...
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {participants.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <span className="truncate">{p.name}</span>
                    {p.locked && (
                      <Badge variant="outline" className="text-[10px] py-0 border-amber-500/40 text-amber-400 gap-1">
                        <Lock className="h-2.5 w-2.5" /> Super Admin
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    {p.roleTitle ? `${p.roleTitle} · ` : ""}
                    {p.email}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-muted-foreground">per card</span>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">₦</span>
                    <Input
                      type="number"
                      min={0}
                      disabled={!canManage || p.locked}
                      value={p.locked ? LOCKED_AMOUNT : p.amount}
                      onChange={(e) => setAmount(p.id, e.target.value)}
                      className="h-8 w-24 pl-6 text-sm font-mono text-right"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="mt-3 text-[11px] text-muted-foreground">
          Total per activation:{" "}
          <span className="font-mono text-foreground">
            {formatNaira(participants.reduce((sum, p) => sum + (p.locked ? LOCKED_AMOUNT : p.amount), 0))}
          </span>
        </p>
      </CardContent>
    </Card>
  );
}

export default CoreDriverFeesCard;
