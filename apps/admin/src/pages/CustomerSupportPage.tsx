import { useEffect, useMemo, useState } from "react";
import {
  LifeBuoy,
  RefreshCw,
  Search,
  Clock,
  CheckCircle2,
  Inbox,
  Paperclip,
  ExternalLink,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { StatCard } from "@/components/admin/StatCard";
import { StatusBanner } from "@/components/admin/StatusBanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useAdminAuth } from "@/hooks/useAdminAuth";

interface SupportTicket {
  id: string;
  user_id: string;
  category: string;
  subject: string;
  message: string;
  evidence_paths: string[] | null;
  status: string;
  admin_response: string | null;
  created_at: string;
  updated_at: string;
}

interface FilerInfo {
  full_name?: string | null;
  email?: string | null;
  member_id?: string | null;
}

const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In Progress" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
];

function statusBadge(status: string) {
  switch (status) {
    case "resolved":
      return "bg-emerald-500/10 text-emerald-600 border-emerald-500/30";
    case "in_progress":
      return "bg-blue-500/10 text-blue-600 border-blue-500/30";
    case "closed":
      return "bg-muted text-muted-foreground border-border";
    default:
      return "bg-amber-500/10 text-amber-600 border-amber-500/30";
  }
}

function statusLabel(status: string) {
  return STATUS_OPTIONS.find((s) => s.value === status)?.label ?? status;
}

export default function CustomerSupportPage() {
  const { profile } = useAdminAuth();
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [filers, setFilers] = useState<Map<string, FilerInfo>>(new Map());
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [draftStatus, setDraftStatus] = useState("open");
  const [draftResponse, setDraftResponse] = useState("");
  const [saving, setSaving] = useState(false);
  const [evidenceUrls, setEvidenceUrls] = useState<{ path: string; url: string | null }[]>([]);

  const loadData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("support_tickets")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);

      const rows = (data || []) as SupportTicket[];
      setTickets(rows);

      const ids = [...new Set(rows.map((t) => t.user_id).filter(Boolean))];
      if (ids.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name, email, member_id")
          .in("id", ids);
        const map = new Map<string, FilerInfo>();
        (profiles || []).forEach((p: any) => map.set(p.id, p));
        setFilers(map);
      } else {
        setFilers(new Map());
      }
    } catch (err: any) {
      console.error("Error loading support tickets:", err);
      setErrorMessage(err.message || "Failed to load support tickets.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      const filer = filers.get(t.user_id);
      return (
        t.subject.toLowerCase().includes(q) ||
        t.message.toLowerCase().includes(q) ||
        (filer?.email || "").toLowerCase().includes(q) ||
        (filer?.full_name || "").toLowerCase().includes(q)
      );
    });
  }, [tickets, filers, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: tickets.length,
      open: tickets.filter((t) => t.status === "open").length,
      inProgress: tickets.filter((t) => t.status === "in_progress").length,
      resolved: tickets.filter((t) => t.status === "resolved").length,
    };
  }, [tickets]);

  const openTicket = (ticket: SupportTicket) => {
    setSelected(ticket);
    setDraftStatus(ticket.status);
    setDraftResponse(ticket.admin_response || "");
    setEvidenceUrls((ticket.evidence_paths || []).map((path) => ({ path, url: null })));

    // Resolve signed URLs for the evidence (private bucket)
    (ticket.evidence_paths || []).forEach(async (path) => {
      const { data } = await supabase.storage
        .from("support-evidence")
        .createSignedUrl(path, 3600);
      setEvidenceUrls((prev) =>
        prev.map((e) => (e.path === path ? { ...e, url: data?.signedUrl ?? null } : e)),
      );
    });
  };

  const saveTicket = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("support_tickets")
        .update({
          status: draftStatus,
          admin_response: draftResponse.trim() || null,
          responded_by: profile?.id ?? null,
          responded_at: new Date().toISOString(),
        })
        .eq("id", selected.id);
      if (error) throw new Error(error.message);

      setTickets((prev) =>
        prev.map((t) =>
          t.id === selected.id
            ? { ...t, status: draftStatus, admin_response: draftResponse.trim() || null }
            : t,
        ),
      );
      setSelected(null);
    } catch (err: any) {
      console.error("Error saving support ticket:", err);
      setErrorMessage(err.message || "Failed to save response.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Customer Support</h1>
            <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300">
              Helpdesk
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Complaints and support requests filed by registered members.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <StatusBanner variant="error" message={errorMessage} />

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Complaints" value={counts.total.toLocaleString()} footer="All time" icon={LifeBuoy} />
        <StatCard label="Open" value={counts.open.toLocaleString()} footer="Awaiting first response" icon={Inbox} />
        <StatCard label="In Progress" value={counts.inProgress.toLocaleString()} footer="Being handled" icon={Clock} />
        <StatCard label="Resolved" value={counts.resolved.toLocaleString()} footer="Closed successfully" icon={CheckCircle2} />
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by subject, message or member..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 pl-8 text-xs"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-full text-xs sm:w-44">
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[160px]">Member</TableHead>
                <TableHead className="min-w-[130px]">Category</TableHead>
                <TableHead className="min-w-[220px]">Subject</TableHead>
                <TableHead className="min-w-[110px]">Status</TableHead>
                <TableHead className="min-w-[150px]">Filed</TableHead>
                <TableHead className="min-w-[90px] text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    Loading complaints...
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    No complaints found.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((ticket) => {
                  const filer = filers.get(ticket.user_id);
                  return (
                    <TableRow key={ticket.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-foreground">
                            {filer?.full_name || "Unknown member"}
                          </span>
                          <span className="text-xs text-muted-foreground">{filer?.email || ticket.user_id}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{ticket.category}</TableCell>
                      <TableCell>
                        <span className="line-clamp-1 text-sm text-foreground">{ticket.subject}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={statusBadge(ticket.status)}>
                          {statusLabel(ticket.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(ticket.created_at).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" className="h-8" onClick={() => openTicket(ticket)}>
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Detail & respond dialog */}
      <Dialog open={!!selected} onOpenChange={(v) => !v && !saving && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-8">{selected.subject}</DialogTitle>
                <DialogDescription>
                  {selected.category} ·{" "}
                  {filers.get(selected.user_id)?.email || selected.user_id} ·{" "}
                  {new Date(selected.created_at).toLocaleString()}
                </DialogDescription>
              </DialogHeader>

              <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <p className="whitespace-pre-wrap text-sm text-foreground">{selected.message}</p>
                </div>

                {(selected.evidence_paths?.length || 0) > 0 && (
                  <div className="space-y-2">
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <Paperclip className="h-3.5 w-3.5" />
                      Evidence
                    </h4>
                    <ul className="flex flex-wrap gap-2">
                      {evidenceUrls.map((item) => (
                        <li key={item.path}>
                          <button
                            type="button"
                            disabled={!item.url}
                            onClick={() => item.url && window.open(item.url, "_blank", "noreferrer")}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:border-primary/40 disabled:opacity-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {item.url ? "Open evidence" : "Loading..."}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Status</label>
                    <Select value={draftStatus} onValueChange={setDraftStatus}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTIONS.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Response to member</label>
                  <Textarea
                    value={draftResponse}
                    onChange={(e) => setDraftResponse(e.target.value)}
                    rows={4}
                    placeholder="Write the resolution or follow-up note..."
                  />
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setSelected(null)} disabled={saving}>
                  Close
                </Button>
                <Button onClick={saveTicket} disabled={saving}>
                  {saving ? "Saving..." : "Save response"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
