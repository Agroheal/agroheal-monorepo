import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  CreditCard,
  ShieldCheck,
  Sprout,
  Users,
  Trophy,
  Landmark,
  PlusCircle,
  UserPlus,
  ArrowRight,
  Clock,
  Banknote,
  LayoutDashboard,
} from "lucide-react";
import { useAdminMembers } from "@/hooks/useAdminMembers";
import { useAdminTierFilter, useTierPartitioned } from "@/context/AdminTierContext";
import { formatWATDateTime } from "@/lib/dateTimeFormat";
import { StatCard } from "@/components/admin/StatCard";
import { SlotCreditorForm } from "@/components/admin/SlotCreditorForm";
import { OfflineRegistrationForm } from "@/components/admin/OfflineRegistrationForm";
import { VerifyFlwPaymentModal } from "@/components/admin/VerifyFlwPaymentModal";
import { StatusBanner } from "@/components/admin/StatusBanner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { adminApiClient } from "@/lib/apiClient";

export default function DashboardPage() {
  const { members, paymentLogs, loading, refetch } = useAdminMembers();
  const { tier } = useAdminTierFilter();
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [showCreditorModal, setShowCreditorModal] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showVerifyFlwModal, setShowVerifyFlwModal] = useState(false);

  const [serverStats, setServerStats] = useState<{
    totalMembers: number;
    liveMembers?: number;
    legacyMembers?: number;
    activeSlots: number;
    liveSlots?: number;
    legacySlots?: number;
    activeGreenCards: number;
    farmGroupsCount: number;
  } | null>(null);

  useEffect(() => {
    adminApiClient.admin
      .getStats()
      .then((data) => setServerStats(data))
      .catch((err) =>
        console.info(
          "[DashboardPage] Express Admin API not reached, using direct database stats:",
          err.message
        )
      );
  }, []);

  const flash = (fn: (v: string) => void, text: string) => {
    fn(text);
    setTimeout(() => fn(""), 4000);
  };

  // Decoupled Central Switch & Aggregate Root projections
  const { active: displayedMembers } = useTierPartitioned(members);
  const { active: displayedLogs } = useTierPartitioned(paymentLogs);

  const registeredMembersCount = useMemo(() => {
    if (serverStats) {
      if (tier === "live") return serverStats.liveMembers ?? displayedMembers.length;
      if (tier === "legacy") return serverStats.legacyMembers ?? displayedMembers.length;
      return serverStats.totalMembers;
    }
    return displayedMembers.length;
  }, [serverStats, displayedMembers.length, tier]);

  const displayedActiveSlots = useMemo(() => {
    if (serverStats) {
      if (tier === "live") return serverStats.liveSlots ?? 0;
      if (tier === "legacy") return serverStats.legacySlots ?? 0;
      return serverStats.activeSlots;
    }
    return displayedLogs
      .filter((p) => p.type === "slot_subscription" && p.status === "active")
      .reduce((sum, p) => sum + p.slots, 0);
  }, [serverStats, displayedLogs, tier]);

  const displayedGreenCards = useMemo(() => {
    return displayedMembers.filter((m) => m.has_green_card).length;
  }, [displayedMembers]);

  const recentMembers = useMemo(() => {
    return displayedMembers.slice(0, 6);
  }, [displayedMembers]);

  return (
    <div className="flex flex-col gap-6">
      <StatusBanner variant="success" message={successMessage} />
      <StatusBanner variant="error" message={errorMessage} />

      {/* Top Header & Quick Actions Bar */}
      <div className="surface edge-glow relative animate-fade-up overflow-hidden p-5 sm:p-6">
        <div className="animate-glow pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-inset ring-primary/25">
              <LayoutDashboard className="h-6 w-6 text-primary" />
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Executive Command Center
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
                Platform operations, community enrollment, and treasury control overview.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            onClick={() => setShowCreditorModal(true)}
            className="text-xs gap-1.5 h-8 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Credit Slots
          </Button>

          <Button
            size="sm"
            onClick={() => setShowRegisterModal(true)}
            className="text-xs gap-1.5 h-8 bg-primary hover:bg-primary/90 text-white"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Register Member
          </Button>

          <Button
            size="sm"
            onClick={() => setShowVerifyFlwModal(true)}
            variant="outline"
            className="text-xs gap-1.5 h-8 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Verify FLW Payment
          </Button>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="text-xs gap-1.5 h-8"
          >
            <Link to="/leaderboard">
              <Trophy className="w-3.5 h-3.5 text-amber-500" />
              Leaderboard
            </Link>
          </Button>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="text-xs gap-1.5 h-8 border-primary/30 text-primary hover:bg-primary/10"
          >
            <Link to="/treasury">
              <Landmark className="w-3.5 h-3.5 text-primary" />
              Treasury
            </Link>
          </Button>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="text-xs gap-1.5 h-8 border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
          >
            <Link to="/treasury?tab=payouts">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
              Payouts &amp; Solvency
            </Link>
          </Button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Registered Members"
          value={registeredMembersCount}
          footer={
            tier === "live"
              ? "Modern platform registered members"
              : tier === "legacy"
              ? "Migrated legacy pre-launch members"
              : serverStats?.liveMembers !== undefined && serverStats?.legacyMembers !== undefined
              ? `${serverStats.liveMembers.toLocaleString()} Modern • ${serverStats.legacyMembers.toLocaleString()} Legacy`
              : `${members.filter((m) => !m.is_legacy).length} Modern • ${members.filter((m) => m.is_legacy).length} Legacy`
          }
          icon={Users}
          accent="emerald"
          loading={loading && !serverStats}
        />
        <StatCard
          label="Green Card Holders"
          value={displayedGreenCards}
          footer={`${Math.max(0, registeredMembersCount - displayedGreenCards)} pending activation`}
          icon={ShieldCheck}
          accent="sky"
          loading={loading && !serverStats}
        />
        <StatCard
          label="Active Farm Slots"
          value={displayedActiveSlots}
          footer={
            tier === "live"
              ? "Modern platform active slots"
              : tier === "legacy"
              ? "Legacy migrated active slots"
              : serverStats?.liveSlots !== undefined && serverStats?.legacySlots !== undefined
              ? `${serverStats.liveSlots.toLocaleString()} Modern • ${serverStats.legacySlots.toLocaleString()} Legacy`
              : "Active community production farm slots"
          }
          icon={Sprout}
          accent="violet"
          loading={loading && !serverStats}
        />
        <StatCard
          label="Total Slot Capital"
          value={`₦${(displayedActiveSlots * 5000).toLocaleString()}`}
          footer="₦3,500 Setup • ₦1,000 Sub • ₦500 Support"
          icon={Banknote}
          accent="amber"
          loading={loading && !serverStats}
        />
        <StatCard
          label="Platform Operations"
          value={displayedLogs.length}
          footer={
            tier === "live"
              ? "Modern platform operations"
              : tier === "legacy"
              ? "Legacy migrated operations"
              : `${paymentLogs.filter((p) => !p.is_legacy).length} Modern • ${paymentLogs.filter((p) => p.is_legacy).length} Legacy`
          }
          icon={CreditCard}
          accent="rose"
          loading={loading}
        />
      </div>

      {/* Financial Structure Summary Card */}
      <div className="surface edge-glow relative animate-fade-up overflow-hidden p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-400 ring-1 ring-inset ring-emerald-500/25 shrink-0">
              <Banknote className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-foreground">Standard Farm Slot Financial Architecture</span>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-400">
                  ₦5,000 / Slot
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Statutory capital distribution applied across all modern community production units and programs.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-4 text-xs font-mono">
            <div className="rounded-xl border border-border/60 bg-background/50 p-2.5 text-center transition-colors hover:border-border">
              <span className="block text-[10px] font-sans text-muted-foreground uppercase font-semibold">Farm Setup / Capital</span>
              <span className="font-bold text-foreground text-xs sm:text-sm">₦3,500</span>
              <span className="block text-[10px] font-sans text-emerald-400 font-medium">70% Allocation</span>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/50 p-2.5 text-center transition-colors hover:border-border">
              <span className="block text-[10px] font-sans text-muted-foreground uppercase font-semibold">Slot Subscription</span>
              <span className="font-bold text-foreground text-xs sm:text-sm">₦1,000</span>
              <span className="block text-[10px] font-sans text-blue-400 font-medium">20% Allocation</span>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/50 p-2.5 text-center transition-colors hover:border-border">
              <span className="block text-[10px] font-sans text-muted-foreground uppercase font-semibold">Support &amp; Commission</span>
              <span className="font-bold text-foreground text-xs sm:text-sm">₦500</span>
              <span className="block text-[10px] font-sans text-amber-400 font-medium">10% Allocation</span>
            </div>
          </div>
        </div>
      </div>

      {/* Treasury, Solvency & Corporate Revenue Quick Command Card */}
      <div className="surface edge-glow relative animate-fade-up overflow-hidden p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-inset ring-primary/25 shrink-0">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-foreground">Treasury, Solvency &amp; Financial Ledger</span>
                <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-mono font-bold text-primary">
                  Item 4.2 Solvency Shield
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Real-time gateway liquidity monitoring, pre-payout solvency verification, corporate revenue margins, and double-entry ledger.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button asChild size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10">
              <Link to="/treasury?tab=payouts">
                <ShieldCheck className="w-3.5 h-3.5" />
                Solvency &amp; Payouts
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-primary/40 text-primary hover:bg-primary/10">
              <Link to="/treasury/corporate-revenue">
                <Landmark className="w-3.5 h-3.5" />
                Corporate Revenue Trail
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-border/70 text-foreground hover:bg-muted/40">
              <Link to="/payments?tab=ledger">
                <CreditCard className="w-3.5 h-3.5 text-blue-400" />
                Master Ledger
              </Link>
            </Button>
          </div>
        </div>
      </div>
      <div className="surface animate-fade-up overflow-hidden p-4">
        <div className="flex items-center justify-between pb-3 border-b border-border mb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-inset ring-primary/25">
              <Clock className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-semibold text-foreground">Recent Member Enrollments</h3>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-xs h-7 gap-1 text-primary">
            <Link to="/members">
              View All Members
              <ArrowRight className="w-3 h-3" />
            </Link>
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] text-muted-foreground uppercase font-semibold border-b border-border bg-muted/40">
              <tr>
                <th className="py-2.5 px-3">Member</th>
                <th className="py-2.5 px-3">Member ID</th>
                <th className="py-2.5 px-3 text-center">Green Card</th>
                <th className="py-2.5 px-3 text-center">Active Slots</th>
                <th className="py-2.5 px-3 text-right">Joined (WAT)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading && members.length === 0 ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-28 bg-muted rounded mb-1" />
                      <div className="h-3 w-36 bg-muted/60 rounded" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-16 bg-muted rounded" />
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="h-4 w-12 bg-muted rounded mx-auto" />
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="h-3.5 w-6 bg-muted rounded mx-auto" />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="h-3.5 w-24 bg-muted rounded ml-auto" />
                    </td>
                  </tr>
                ))
              ) : recentMembers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted-foreground">
                    No members enrolled yet.
                  </td>
                </tr>
              ) : (
                recentMembers.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-2.5 px-3">
                      <div className="flex flex-col">
                        <span className="font-medium text-foreground">{m.full_name || "Unnamed"}</span>
                        <span className="text-[11px] text-muted-foreground">{m.email}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      {m.member_id || <span className="text-muted-foreground">-</span>}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {m.has_green_card ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-semibold">
                      {m.total_slots || 0}
                    </td>
                    <td className="py-2.5 px-3 text-right text-muted-foreground text-[11px] whitespace-nowrap">
                      {m.created_at ? formatWATDateTime(m.created_at) : "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Quick Slot Creditor */}
      <Dialog open={showCreditorModal} onOpenChange={setShowCreditorModal}>
        <DialogContent className="w-[95vw] sm:max-w-xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Quick Farm Slot Allocation</DialogTitle>
            <DialogDescription>
              Allocate approved farm slots directly to an active member.
            </DialogDescription>
          </DialogHeader>
          <SlotCreditorForm
            key={showCreditorModal ? "open" : "closed"}
            members={members}
            onCredited={() => {
              refetch();
              setShowCreditorModal(false);
            }}
            onSuccess={(msg) => flash(setSuccessMessage, msg)}
            onError={(msg) => flash(setErrorMessage, msg)}
          />
        </DialogContent>
      </Dialog>

      {/* Modal: Quick Offline Registration */}
      <Dialog open={showRegisterModal} onOpenChange={setShowRegisterModal}>
        <DialogContent className="w-[95vw] sm:max-w-xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Offline Member Registration</DialogTitle>
            <DialogDescription>
              Register and activate a member who paid via offline bank transfer.
            </DialogDescription>
          </DialogHeader>
          <OfflineRegistrationForm
            key={showRegisterModal ? "open" : "closed"}
            onRegistered={() => {
              refetch();
              setShowRegisterModal(false);
            }}
            onSuccess={(msg) => flash(setSuccessMessage, msg)}
            onError={(msg) => flash(setErrorMessage, msg)}
          />
        </DialogContent>
      </Dialog>

      {/* Modal: Verify Flutterwave Payment */}
      <VerifyFlwPaymentModal
        key={showVerifyFlwModal ? "open" : "closed"}
        open={showVerifyFlwModal}
        onOpenChange={setShowVerifyFlwModal}
      />
    </div>
  );
}
