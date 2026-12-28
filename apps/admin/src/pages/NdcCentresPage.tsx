import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Search,
  RefreshCw,
  FileSpreadsheet,
  Building2,
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { recordAuditEvent } from "@/lib/adminActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { exportToExcel } from "@shared";
import type { NdcCentre, NdcStatus } from "@shared";
import { resolveMemberConsoleUrl } from "@/components/layout/AdminLayout";
import { cn } from "@/lib/utils";

interface OperatorOption {
  id: string;
  full_name: string | null;
  email: string | null;
}

interface CentreFormState {
  name: string;
  operator_name: string;
  operator_email: string;
  state: string;
  lga: string;
  address: string;
  capacity: string;
  status: NdcStatus;
  is_headquarters: boolean;
}

const EMPTY_FORM: CentreFormState = {
  name: "",
  operator_name: "",
  operator_email: "",
  state: "",
  lga: "",
  address: "",
  capacity: "",
  status: "active",
  is_headquarters: false,
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatDate(value: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function NdcCentresPage() {
  const { canManageNdc } = useAdminAuth();
  const canManage = canManageNdc;

  const [centres, setCentres] = useState<NdcCentre[]>([]);
  const [operatorMap, setOperatorMap] = useState<Record<string, OperatorOption>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<NdcCentre | null>(null);
  const [form, setForm] = useState<CentreFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("ndc_centres")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data || []) as NdcCentre[];
      setCentres(rows);

      const operatorIds = Array.from(new Set(rows.map((c) => c.operator_id).filter(Boolean))) as string[];
      const map: Record<string, OperatorOption> = {};
      if (operatorIds.length > 0) {
        const { data: profs, error: profErr } = await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", operatorIds);
        if (profErr) throw profErr;
        ((profs || []) as OperatorOption[]).forEach((p) => {
          map[p.id] = p;
        });
      }
      setOperatorMap(map);
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to load NDC centres.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredCentres = useMemo(() => {
    const term = search.trim().toLowerCase();
    return centres.filter((c) => {
      if (!term) return true;
      const operator = c.operator_id ? operatorMap[c.operator_id] : undefined;
      return (
        c.name?.toLowerCase().includes(term) ||
        c.slug?.toLowerCase().includes(term) ||
        c.state?.toLowerCase().includes(term) ||
        c.lga?.toLowerCase().includes(term) ||
        operator?.full_name?.toLowerCase().includes(term) ||
        operator?.email?.toLowerCase().includes(term)
      );
    });
  }, [centres, search, operatorMap]);

  const centreNameById = useMemo(
    () => Object.fromEntries(centres.map((c) => [c.id, c.name])) as Record<string, string>,
    [centres],
  );

  const childCountByHq = useMemo(() => {
    const map: Record<string, number> = {};
    centres.forEach((c) => {
      if (c.headquarters_id) map[c.headquarters_id] = (map[c.headquarters_id] || 0) + 1;
    });
    return map;
  }, [centres]);

  const summary = useMemo(
    () => ({
      total: centres.length,
      hq: centres.filter((c) => c.is_headquarters).length,
      sub: centres.filter((c) => !c.is_headquarters).length,
      needsOperator: centres.filter((c) => c.is_headquarters && !c.operator_id).length,
    }),
    [centres],
  );

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (centre: NdcCentre) => {
    const op = centre.operator_id ? operatorMap[centre.operator_id] : undefined;
    setEditing(centre);
    setForm({
      name: centre.name || "",
      operator_name: op?.full_name || "",
      operator_email: op?.email || "",
      state: centre.state || "",
      lga: centre.lga || "",
      address: centre.address || "",
      capacity: centre.capacity === null || centre.capacity === undefined ? "" : String(centre.capacity),
      status: centre.status,
      is_headquarters: Boolean(centre.is_headquarters),
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!canManage) {
      flash(setErrorMessage, "Only platform admins can manage NDC centres.");
      return;
    }
    const name = form.name.trim();
    if (!name) {
      flash(setErrorMessage, "Centre name is required.");
      return;
    }
    const slug = slugify(name);
    if (!slug) {
      flash(setErrorMessage, "A valid slug could not be generated from the name.");
      return;
    }

    setSaving(true);
    setErrorMessage("");
    try {
      // Turn the typed operator email into a standalone NDC login (no member
      // account involved). Reusing an existing email is safe/idempotent.
      const operatorEmail = form.operator_email.trim().toLowerCase();
      let operatorId: string | null = editing?.operator_id ?? null;
      if (operatorEmail) {
        const { data: createdId, error: opError } = await supabase.rpc("admin_create_ndc_operator", {
          p_email: operatorEmail,
          p_full_name: form.operator_name.trim() || null,
        });
        if (opError) throw opError;
        operatorId = (createdId as string) || operatorId;

        // Email the operator so they know the account exists and can set their
        // own password. Skip if the operator email did not change on an edit.
        const previousEmail = editing?.operator_id
          ? operatorMap[editing.operator_id]?.email?.toLowerCase() ?? null
          : null;
        if (operatorEmail !== previousEmail) {
          const { error: mailError } = await supabase.auth.resetPasswordForEmail(operatorEmail, {
            redirectTo: `${resolveMemberConsoleUrl()}/reset-password`,
          });
          if (mailError) {
            console.warn("[NDC] Operator welcome email could not be sent:", mailError.message);
          }
        }
      }

      const payload: Record<string, unknown> = {
        name,
        slug,
        operator_id: operatorId,
        state: form.state.trim() || null,
        lga: form.lga.trim() || null,
        address: form.address.trim() || null,
        capacity: form.capacity.trim() ? Number(form.capacity) : null,
        status: form.status,
        is_headquarters: form.is_headquarters,
      };
      if (editing?.id) payload.id = editing.id;

      const { error } = await supabase.from("ndc_centres").upsert(payload);
      if (error) throw error;

      const isEdit = Boolean(editing?.id);
      await recordAuditEvent({
        action: isEdit ? "NDC_UPDATE_CENTRE" : "NDC_CREATE_CENTRE",
        entity_type: "ndc_centres",
        entity_id: editing?.id || null,
        payload: { ...payload },
      });

      flash(setSuccessMessage, `NDC centre "${name}" ${isEdit ? "updated" : "created"}.`);
      setDialogOpen(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to save NDC centre.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (centre: NdcCentre) => {
    if (!canManage) {
      flash(setErrorMessage, "Only platform admins can delete NDC centres.");
      return;
    }
    if (!window.confirm(`Delete NDC centre "${centre.name}"? This cannot be undone.`)) return;

    setBusyId(centre.id);
    setErrorMessage("");
    try {
      const { error } = await supabase.from("ndc_centres").delete().eq("id", centre.id);
      if (error) throw error;

      await recordAuditEvent({
        action: "NDC_DELETE_CENTRE",
        entity_type: "ndc_centres",
        entity_id: centre.id,
        payload: { centre_id: centre.id, name: centre.name, slug: centre.slug },
      });

      flash(setSuccessMessage, `NDC centre "${centre.name}" deleted.`);
      await loadData();
    } catch (err) {
      flash(setErrorMessage, (err as Error).message || "Failed to delete NDC centre.");
    } finally {
      setBusyId(null);
    }
  };

  const handleExportExcel = () => {
    const dateStamp = new Date().toISOString().split("T")[0];
    const rows = filteredCentres.map((c, idx) => {
      const operator = c.operator_id ? operatorMap[c.operator_id] : undefined;
      return {
        "S/N": idx + 1,
        Name: c.name,
        Slug: c.slug,
        Type: c.is_headquarters ? "Headquarters" : "Centre",
        "Under HQ": c.headquarters_id ? centreNameById[c.headquarters_id] ?? "—" : "—",
        Operator: operator?.full_name || "—",
        "Operator Email": operator?.email || "—",
        State: c.state || "—",
        LGA: c.lga || "—",
        Capacity: c.capacity ?? "—",
        Status: c.status,
        Created: formatDate(c.created_at),
      };
    });

    exportToExcel({
      filename: `NDC_Centres_${dateStamp}.xlsx`,
      sheets: [{ sheetName: "NDC Centres", data: rows }],
    });
    flash(setSuccessMessage, `Exported ${filteredCentres.length} NDC centres to Excel.`);
  };

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            NDC Centres
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Manage Neighbourhood Distribution Centres — operators, coverage &amp; capacity.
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
            disabled={filteredCentres.length === 0}
            className="gap-1.5 text-xs font-semibold border-emerald-600/30 text-emerald-500 hover:bg-emerald-500/10"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" /> Export
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canManage}
            onClick={openCreate}
            className="gap-1.5 text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Add Centre
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total centres", value: summary.total, cls: "border-border bg-muted/30 text-foreground" },
          { label: "Headquarters", value: summary.hq, cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
          { label: "Centres", value: summary.sub, cls: "border-sky-500/30 bg-sky-500/10 text-sky-500" },
          {
            label: "HQ needs operator",
            value: summary.needsOperator,
            cls: summary.needsOperator
              ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
              : "border-border bg-muted/30 text-muted-foreground",
          },
        ].map((s) => (
          <div key={s.label} className={cn("rounded-xl border px-4 py-3", s.cls)}>
            <p className="text-2xl font-bold leading-none">{s.value}</p>
            <p className="mt-1 text-[11px] font-medium">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          placeholder="Search centre, operator, state, LGA..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-8 text-xs bg-muted/40 border-border"
        />
      </div>

      {loading && centres.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading NDC centres...
        </div>
      ) : filteredCentres.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
          No NDC centres match the current search.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-4 py-3 font-medium">Centre</TableHead>
                <TableHead className="px-4 py-3 font-medium">Type</TableHead>
                <TableHead className="px-4 py-3 font-medium">Operator</TableHead>
                <TableHead className="px-4 py-3 font-medium">Location</TableHead>
                <TableHead className="px-4 py-3 font-medium">Capacity</TableHead>
                <TableHead className="px-4 py-3 font-medium">Status</TableHead>
                <TableHead className="px-4 py-3 text-right font-medium">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCentres.map((centre) => {
                const operator = centre.operator_id ? operatorMap[centre.operator_id] : undefined;
                const isBusy = busyId === centre.id;
                return (
                  <TableRow key={centre.id} className="hover:bg-muted/20">
                    <TableCell className="px-4 py-3">
                      <div className="font-medium text-foreground">{centre.name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{centre.slug}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      {centre.is_headquarters ? (
                        <>
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                          >
                            Headquarters
                          </Badge>
                          <div className="mt-1 text-[11px] text-muted-foreground">
                            {childCountByHq[centre.id] || 0} centre{(childCountByHq[centre.id] || 0) === 1 ? "" : "s"} under it
                          </div>
                        </>
                      ) : (
                        <>
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-sky-500/10 text-sky-500 border-sky-500/30"
                          >
                            Centre
                          </Badge>
                          {centre.headquarters_id && (
                            <div className="mt-1 text-[11px] text-muted-foreground">
                              under {centreNameById[centre.headquarters_id] ?? "—"}
                            </div>
                          )}
                        </>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      {operator ? (
                        <>
                          <div className="text-sm text-foreground">{operator.full_name || "—"}</div>
                          <div className="text-[11px] text-muted-foreground">{operator.email}</div>
                        </>
                      ) : centre.is_headquarters ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-500">
                          <AlertTriangle className="h-3 w-3" /> Needs operator
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-foreground">
                      {[centre.lga, centre.state].filter(Boolean).join(", ") || "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono text-xs text-foreground">
                      {centre.capacity ?? "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          centre.status === "active"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            : "bg-muted text-muted-foreground border-border",
                        )}
                      >
                        {centre.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage}
                              onClick={() => openEdit(centre)}
                              className="h-7 px-2 text-[11px] gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage}
                              onClick={() => handleDelete(centre)}
                              className="h-7 px-2 text-[11px] gap-1 border-destructive/30 text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </Button>
                          </>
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
        Showing <span className="font-semibold text-foreground">{filteredCentres.length}</span> of{" "}
        <span className="font-semibold text-foreground">{centres.length}</span> NDC centres.
      </p>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setEditing(null);
            setForm(EMPTY_FORM);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-primary" />
              {editing ? "Edit NDC Centre" : "Add NDC Centre"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              The slug is generated automatically from the centre name.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ndc-name" className="text-xs">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ndc-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Ikeja Neighbourhood Distribution Centre"
                className="text-xs"
              />
              {form.name.trim() && (
                <p className="text-[10px] text-muted-foreground font-mono">slug: {slugify(form.name) || "—"}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-operator-name" className="text-xs">
                Operator name
              </Label>
              <Input
                id="ndc-operator-name"
                value={form.operator_name}
                onChange={(e) => setForm((f) => ({ ...f, operator_name: e.target.value }))}
                placeholder="e.g. Musa Ibrahim"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-operator-email" className="text-xs">
                Operator email
              </Label>
              <Input
                id="ndc-operator-email"
                type="email"
                value={form.operator_email}
                onChange={(e) => setForm((f) => ({ ...f, operator_email: e.target.value }))}
                placeholder="operator@example.com"
                className="text-xs"
              />
            </div>

            <p className="text-[10px] text-muted-foreground sm:col-span-2">
              The operator is emailed a link to set their password (they can also sign in with the
              default password{" "}
              <span className="font-mono font-semibold text-foreground">1234567890</span>). No member
              account is involved.
            </p>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-state" className="text-xs">
                State
              </Label>
              <Input
                id="ndc-state"
                value={form.state}
                onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                placeholder="e.g. Lagos"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-lga" className="text-xs">
                LGA
              </Label>
              <Input
                id="ndc-lga"
                value={form.lga}
                onChange={(e) => setForm((f) => ({ ...f, lga: e.target.value }))}
                placeholder="e.g. Ikeja"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ndc-address" className="text-xs">
                Address
              </Label>
              <Input
                id="ndc-address"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Street address"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-capacity" className="text-xs">
                Capacity
              </Label>
              <Input
                id="ndc-capacity"
                type="number"
                value={form.capacity}
                onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
                placeholder="e.g. 500"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ndc-status" className="text-xs">
                Status
              </Label>
              <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v as NdcStatus }))}>
                <SelectTrigger id="ndc-status" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active" className="text-xs">
                    Active
                  </SelectItem>
                  <SelectItem value="inactive" className="text-xs">
                    Inactive
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 sm:col-span-2">
              <div>
                <Label htmlFor="ndc-hq" className="text-xs font-medium">
                  Headquarters
                </Label>
                <p className="text-[10px] text-muted-foreground">
                  Members register under a headquarters, which approves them.
                </p>
              </div>
              <Switch
                id="ndc-hq"
                checked={form.is_headquarters}
                onCheckedChange={(v) => setForm((f) => ({ ...f, is_headquarters: v }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                setEditing(null);
                setForm(EMPTY_FORM);
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button type="button" disabled={saving} onClick={handleSave} className="text-xs font-semibold gap-1.5">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Building2 className="w-3.5 h-3.5" />}
              {editing ? "Save Changes" : "Create Centre"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
