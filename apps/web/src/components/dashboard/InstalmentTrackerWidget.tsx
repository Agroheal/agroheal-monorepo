import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Wallet,
  CreditCard,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Info,
  Clock,
  ArrowRight,
  X,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiClient, type InstalmentPlanData } from "@/lib/apiClient";
import { supabase } from "@/lib/supabaseClient";
import { PaymentMethodSelector } from "../checkout/PaymentMethodSelector";
import { usePaymentGateway } from "@/hooks/usePaymentGateway";
import {
  savePendingInstalmentPayment,
  recordInstalmentPayment,
  retryPendingInstalmentPayments,
  scheduleInstalmentRetries,
} from "@/lib/pendingInstalmentPayments";

interface InstalmentTrackerWidgetProps {
  onPlanUpdated?: () => void;
}

export function InstalmentTrackerWidget({ onPlanUpdated }: InstalmentTrackerWidgetProps) {
  const [loading, setLoading] = useState(true);
  const [plan, setPlan] = useState<InstalmentPlanData | null>(null);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [userProfile, setUserProfile] = useState<{ id: string; email: string; full_name?: string; phone?: string } | null>(null);
  const [showPayModal, setShowPayModal] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<"wallet" | "flutterwave" | "nomba">("wallet");
  const { launchPayment } = usePaymentGateway();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("agroheal_instalment_widget_expanded");
      if (stored !== null) return stored === "true";
    } catch {}
    return false; // Collapsed by default so dashboard overview content is always immediately accessible
  });

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("agroheal_instalment_widget_expanded", String(next));
      } catch {}
      return next;
    });
  };

  const fetchPlanData = async () => {
    try {
      setLoading(true);
      // Record any earlier repayment that was paid (e.g. by bank transfer) but
      // never confirmed because the gateway popup was closed first.
      const authUser = (await supabase.auth.getUser()).data.user;
      if (authUser) {
        await retryPendingInstalmentPayments(authUser.id).catch(() => 0);
      }
      const res = await apiClient.instalments.getMyPlan();
      if (res.hasPlan && res.plan) {
        setPlan(res.plan);
      } else {
        setPlan(null);
      }

      // Fetch live wallet balance and profile for checkout
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, email, full_name, phone, wallet_balance")
          .eq("id", user.id)
          .single();

        if (profile) {
          setUserProfile(profile);
          setWalletBalance(Number(profile.wallet_balance) || 0);
        }
      }
    } catch (err: any) {
      console.warn("[InstalmentTrackerWidget] Error loading plan:", err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlanData();
    const handleUpdate = () => {
      fetchPlanData();
    };
    window.addEventListener("agroheal:instalment_updated", handleUpdate);
    return () => {
      window.removeEventListener("agroheal:instalment_updated", handleUpdate);
    };
  }, []);

  if (loading || !plan) {
    return null; // Do not render if member has no instalment plan
  }

  // If already fully paid, completely leave
  if (plan.status === "FULLY_PAID") {
    return null;
  }

  const currentAmountDue = Number(plan.currentAmountDue ?? (plan as any).scheduledAmountDue ?? 1000);
  const remainingBalance = Number(plan.remainingBalance ?? (plan as any).totalOutstandingBalance ?? (plan as any).outstandingPrincipal ?? 0);
  const cumulativePaid = Number(plan.cumulativePaid ?? 0);
  const totalRegistrationFee = Number(plan.totalRegistrationFee ?? 15000);
  const currentWeek = Number(plan.currentWeek ?? 1);
  const percentComplete = Math.min(100, Math.round(((cumulativePaid) / (totalRegistrationFee || 15000)) * 100));

  const dueDate = plan.nextPaymentDueDate ? new Date(plan.nextPaymentDueDate) : null;
  const now = new Date();
  const msDiff = dueDate ? dueDate.getTime() - now.getTime() : 0;
  const daysDiff = Math.ceil(msDiff / (1000 * 60 * 60 * 24));
  const isOverdue = plan.status === "OVERDUE" || plan.isOverdue || Boolean((plan as any).unpaidOverdueCharges) || (dueDate ? msDiff < 0 && daysDiff < 0 : false);
  const isDueToday = !isOverdue && daysDiff <= 0;
  const isUpcoming = !isOverdue && !isDueToday;

  const starterPack10kCompleted = Boolean(plan.milestones?.starterPack10kReleased ?? (plan.milestones as any)?.m10k?.completed ?? cumulativePaid >= 10000);
  const farmSlot15kAllocated = Boolean(plan.milestones?.farmSlot15kAllocated ?? (plan.milestones as any)?.m15k?.completed ?? cumulativePaid >= 15000);

  const dueDateFormatted = dueDate
    ? dueDate.toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Immediate";

  const handlePayWithWallet = async () => {
    if (isSubmitting) return;
    if (walletBalance < currentAmountDue) {
      toast({
        title: "Insufficient Wallet Balance",
        description: `Your available balance (₦${walletBalance.toLocaleString()}) is less than the required amount (₦${currentAmountDue.toLocaleString()}). Please pay via Flutterwave.`,
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await apiClient.instalments.payWithWallet(currentAmountDue);
      toast({
        title: "Payment Successful! 🎉",
        description: `₦${currentAmountDue.toLocaleString()} paid successfully from your wallet balance.`,
      });
      setShowPayModal(false);
      await fetchPlanData();
      if (onPlanUpdated) onPlanUpdated();
    } catch (err: any) {
      toast({
        title: "Payment Failed",
        description: err.message || "Failed to process wallet payment.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePayOnline = async () => {
    if (isSubmitting || !userProfile) return;

    const gateway = selectedMethod === "nomba" ? "nomba" : "flutterwave";
    const txRef = `INST_REPAY_${plan.id}_${Date.now()}`;
    const amountToPay = currentAmountDue;

    setIsSubmitting(true);

    // Remember the payment BEFORE the gateway opens, so a bank transfer that
    // confirms after the popup is closed is still recorded later.
    savePendingInstalmentPayment({ reference: txRef, amount: amountToPay, gateway, userId: userProfile.id });
    let succeeded = false;
    const refreshAfterRecord = () => {
      fetchPlanData();
      if (onPlanUpdated) onPlanUpdated();
    };

    try {
      await launchPayment({
        gateway,
        amount: amountToPay,
        txRef,
        customerEmail: userProfile.email,
        customerName: userProfile.full_name || userProfile.email,
        customerPhone: userProfile.phone || "",
        title: `AgroHeal GreenCard Instalment (₦${amountToPay.toLocaleString()})`,
        description: isOverdue
          ? `Weekly Instalment + Overdue Surcharge (Week ${currentWeek})`
          : `Weekly Instalment (Week ${currentWeek})`,
        onSuccess: async (payRes) => {
          succeeded = true;
          try {
            const result = await recordInstalmentPayment({
              reference: txRef,
              amount: amountToPay,
              gateway,
              gatewayRef: payRes.gatewayRef,
            });

            if (result === "not_yet") {
              toast({
                title: "Payment received — confirming",
                description: `We are still confirming your ₦${amountToPay.toLocaleString()} payment and will keep retrying automatically. If it does not show within 30 minutes, contact support with reference ${txRef}.`,
              });
              scheduleInstalmentRetries(userProfile.id, refreshAfterRecord);
            } else {
              toast({
                title: "Instalment Paid! 🎉",
                description: `Your payment of ₦${amountToPay.toLocaleString()} has been confirmed.`,
              });
            }

            setShowPayModal(false);
            await fetchPlanData();
            if (onPlanUpdated) onPlanUpdated();
          } finally {
            setIsSubmitting(false);
          }
        },
        onClose: () => {
          setIsSubmitting(false);
          if (!succeeded) {
            // Bank transfers usually confirm after the popup is closed.
            scheduleInstalmentRetries(userProfile.id, refreshAfterRecord);
          }
        },
        onError: (err) => {
          setIsSubmitting(false);
          toast({
            title: "Payment Error",
            description: err.message || "Failed to initialize payment gateway.",
            variant: "destructive",
          });
        },
      });
    } catch (err: any) {
      setIsSubmitting(false);
      toast({
        title: "Payment Error",
        description: err.message || "Failed to initialize payment gateway.",
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <div className="w-full bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden mb-6 transition-all hover:shadow-md">
        {/* Top Status Header */}
        <div className={`px-5 sm:px-7 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
          isOverdue ? "bg-amber-50/60 border-amber-100" : "bg-emerald-50/50 border-emerald-100/60"
        }`}>
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
              isOverdue ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
            }`}>
              {isOverdue ? <AlertTriangle className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-gray-900">GreenCard Registration Payment Plan</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                  isOverdue
                    ? "bg-amber-200/80 text-amber-900"
                    : isDueToday
                    ? "bg-amber-100 text-amber-900 font-bold"
                    : "bg-emerald-100 text-emerald-800"
                }`}>
                  {isOverdue
                    ? "Payment Overdue"
                    : isDueToday
                    ? "Due Today"
                    : `Active · Week ${currentWeek} · On Track`}
                </span>
              </div>
              <p className="text-xs text-gray-600 mt-0.5">
                {isOverdue
                  ? `Overdue since ${dueDateFormatted}. Late fee of ₦500 applied.`
                  : isDueToday
                  ? `Weekly instalment is due today (${dueDateFormatted}).`
                  : `Next instalment scheduled for ${dueDateFormatted} (in ${daysDiff} day${daysDiff === 1 ? "" : "s"}).`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <Button
              onClick={() => setShowPayModal(true)}
              size="sm"
              className={`rounded-xl px-3.5 py-1.5 font-bold text-xs shadow-sm transition-all cursor-pointer ${
                isOverdue
                  ? "bg-amber-600 hover:bg-amber-700 text-white"
                  : isDueToday
                  ? "bg-amber-600 hover:bg-amber-700 text-white"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }`}
            >
              {isOverdue
                ? `Pay ₦${currentAmountDue.toLocaleString()} Overdue`
                : isDueToday
                ? `Pay ₦${currentAmountDue.toLocaleString()} Due Today`
                : `Pay ₦${currentAmountDue.toLocaleString()} Early`}
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>

            <button
              type="button"
              onClick={toggleExpanded}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200/90 hover:border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 transition-all cursor-pointer shadow-2xs"
              title={isExpanded ? "Collapse plan breakdown" : "View full plan breakdown & milestones"}
            >
              <span>{isExpanded ? "Hide Details" : "Plan Details"}</span>
              {isExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-gray-500" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
              )}
            </button>
          </div>
        </div>

        {/* Compact Overview Progress Bar (When collapsed) */}
        {!isExpanded && (
          <div className="px-5 sm:px-7 py-2.5 bg-gray-50/70 border-t border-gray-100 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="font-semibold text-gray-800">Progress:</span>
              <span className="font-mono font-bold text-emerald-700">₦{cumulativePaid.toLocaleString()} / ₦15,000</span>
              <span className="text-gray-400">({percentComplete}%)</span>
            </div>
            <div className="flex-1 max-w-[200px] sm:max-w-xs h-2 bg-gray-200/80 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isOverdue ? "bg-amber-500" : "bg-emerald-600"
                }`}
                style={{ width: `${percentComplete}%` }}
              />
            </div>
          </div>
        )}

        {/* Core Progress & Metrics (Expandable) */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-gray-100"
            >
              <div className="p-5 sm:p-7">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100/80">
              <span className="text-xs text-gray-500 font-medium">Cumulative Paid</span>
              <div className="text-xl font-black text-gray-900 font-mono mt-1">
                ₦{cumulativePaid.toLocaleString()}
                <span className="text-xs text-gray-400 font-normal ml-1">/ ₦15,000</span>
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                ₦{remainingBalance.toLocaleString()} remaining
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100/80">
              <span className="text-xs text-gray-500 font-medium">Current Amount Due</span>
              <div className={`text-xl font-black font-mono mt-1 ${isOverdue ? "text-amber-700" : "text-emerald-700"}`}>
                ₦{currentAmountDue.toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                {isOverdue
                  ? "₦1,000 weekly + ₦500 late surcharge"
                  : "Standard weekly instalment"}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100/80">
              <span className="text-xs text-gray-500 font-medium">Due Date</span>
              <div className="text-xl font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-gray-400" />
                <span className="text-sm sm:text-base">{dueDateFormatted}</span>
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                {isOverdue ? "Strict 0-hour grace period" : "7 days between instalments"}
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mb-6">
            <div className="flex justify-between items-center text-xs font-semibold text-gray-700 mb-2">
              <span>Overall Registration Progress</span>
              <span className="font-mono text-emerald-700 font-bold">{percentComplete}% Complete</span>
            </div>
            <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden p-0.5 border border-gray-200/50">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${percentComplete}%` }}
                transition={{ duration: 0.8, ease: "easeOut" }}
                className={`h-full rounded-full ${
                  isOverdue ? "bg-amber-500" : "bg-emerald-600"
                }`}
              />
            </div>
          </div>

          {/* Milestone Badges Visualizer */}
          <div className="border-t border-gray-100 pt-5">
            <h5 className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-3">
              Registration Milestones
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Milestone 1: ₦2,000 */}
              <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-100 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-emerald-950">₦2,000 · Registration & Matrix</div>
                  <p className="text-[11px] text-emerald-800 leading-tight mt-0.5">
                    GreenCard ID, 5×7 Matrix placement, First 5 qualification, & ₦1,000 sponsor bonus.
                  </p>
                </div>
              </div>

              {/* Milestone 2: ₦10,000 */}
              <div className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${
                starterPack10kCompleted
                  ? "bg-emerald-50/60 border-emerald-100"
                  : "bg-gray-50/80 border-gray-100 opacity-80"
              }`}>
                {starterPack10kCompleted ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <Lock className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className={`text-xs font-bold ${starterPack10kCompleted ? "text-emerald-950" : "text-gray-700"}`}>
                    ₦10,000 · Starter Pack & Bonus
                  </div>
                  <p className="text-[11px] text-gray-600 leading-tight mt-0.5">
                    100g Mushroom Power pack released & ₦1,000 sponsor bonus credited.
                  </p>
                </div>
              </div>

              {/* Milestone 3: ₦15,000 */}
              <div className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${
                farmSlot15kAllocated
                  ? "bg-emerald-50/60 border-emerald-100"
                  : "bg-gray-50/80 border-gray-100 opacity-80"
              }`}>
                {farmSlot15kAllocated ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <Lock className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className={`text-xs font-bold ${farmSlot15kAllocated ? "text-emerald-950" : "text-gray-700"}`}>
                    ₦15,000 · Farm Slot & Full Settlement
                  </div>
                  <p className="text-[11px] text-gray-600 leading-tight mt-0.5">
                    1 compulsory Mushroom Village slot credited & ₦500 sponsor bonus released.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Policy Callout Banner */}
          <div className="mt-5 p-3.5 rounded-xl bg-gray-50 border border-gray-200/60 flex items-start gap-2.5 text-xs text-gray-600">
            <Info className="w-4 h-4 text-gray-500 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-gray-800">Withdrawal Notice: </span>
              External cash withdrawals unlock once you complete your First 5 direct referrals (with at least ₦2,000 each) or fully settle your ₦15,000 registration fee. You may also use your internal wallet earnings at any time to pay subsequent weekly instalments.
            </div>
          </div>
        </div>
      </motion.div>
    )}
  </AnimatePresence>
</div>

      {/* Pay Instalment Modal */}
      <AnimatePresence>
        {showPayModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-gray-100"
            >
              <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-gray-900">Pay Weekly Instalment</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Week {currentWeek} · Total Due: ₦{currentAmountDue.toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => setShowPayModal(false)}
                  className="p-1 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {isOverdue && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Overdue Surcharge Included:</span> This payment includes ₦1,000 weekly principal and ₦500 late surcharge.
                    </div>
                  </div>
                )}

                <PaymentMethodSelector
                  selectedMethod={selectedMethod}
                  onSelectMethod={setSelectedMethod}
                  amount={currentAmountDue}
                  showWallet={true}
                  walletBalance={walletBalance}
                  disabled={isSubmitting}
                />
              </div>

              <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowPayModal(false)}
                  disabled={isSubmitting}
                  className="rounded-xl"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={isSubmitting || (selectedMethod === "wallet" && walletBalance < currentAmountDue)}
                  onClick={selectedMethod === "wallet" ? handlePayWithWallet : handlePayOnline}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-60 disabled:cursor-not-allowed disabled:pointer-events-none"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    `Pay ₦${currentAmountDue.toLocaleString()} Now`
                  )}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
