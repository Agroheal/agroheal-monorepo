import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { Member, PaymentLog } from "@/types/admin";

interface RawProfileRow {
  id: string;
  full_name?: string;
  email?: string;
  phone?: string;
  phone_number?: string;
  member_id?: string;
  referral_code?: string;
  referred_by?: string;
  sponsor_id?: string;
  has_purchased_starter_pack?: boolean;
  is_wealth_creation_active?: boolean;
  placement_parent_id?: string;
  matrix_depth?: number;
  matrix_position?: number;
  placement_status?: string;
  role?: string;
  created_at?: string;
  is_green_card_holder?: boolean;
  has_greencard?: boolean;
  country?: string;
  state?: string;
  lga?: string;
  address?: string;
  is_legacy?: boolean;
  advance_debt_balance?: number;
  is_suspended?: boolean;
  can_manage_system_configs?: boolean;
  custom_permissions?: Record<string, boolean>;
}

interface RawSlotRow {
  id?: string;
  user_id: string;
  status?: string;
  project_category?: string;
  slots?: number;
  amount?: number;
  last_payment_date?: string;
  created_at?: string;
  is_legacy?: boolean;
}

interface RawPaymentRow {
  id?: string;
  user_id: string;
  amount?: number;
  project_category?: string;
  created_at?: string;
  slots?: number;
  status?: string;
  is_legacy?: boolean;
}

interface RawSubscriptionRow {
  user_id: string;
  status?: string;
  expires_at: string;
}

interface RawTransactionRow {
  id: string | number;
  user_id?: string;
  amount?: string | number;
  status?: string;
  project_category?: string;
  created_at?: string;
  transaction_ref?: string;
  payment_reference?: string;
  email?: string;
  is_legacy?: boolean;
}

export function useAdminMembers() {
  const [members, setMembers] = useState<Member[]>([]);
  const [paymentLogs, setPaymentLogs] = useState<PaymentLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refetch = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [profilesRes, slotsRes, otherPayRes, subscriptionsRes, txRes] = await Promise.all([
        supabase.rpc("get_admin_members").then((res) => {
          if (res.error) {
            return supabase.from("profiles").select("*").order("created_at", { ascending: false });
          }
          return res;
        }),
        supabase.from("slot_subscriptions").select("*").order("last_payment_date", { ascending: false }),
        supabase.from("other_payments").select("*").order("created_at", { ascending: false }),
        supabase.from("subscriptions").select("*").eq("plan", "green_card"),
        supabase.from("transactions").select("*").order("created_at", { ascending: false }).limit(300),
      ]);

      if (profilesRes.error) throw profilesRes.error;
      if (slotsRes.error) throw slotsRes.error;

      const profiles = (profilesRes.data || []) as RawProfileRow[];
      const slots = (slotsRes.data || []) as RawSlotRow[];
      const otherPayments = (otherPayRes.data || []) as RawPaymentRow[];
      const subscriptions = (subscriptionsRes?.data || []) as RawSubscriptionRow[];
      const transactions = (txRes?.data || []) as RawTransactionRow[];

      // High-performance O(1) index maps to replace nested O(N*M) filters
      const activeSlotsByUser = new Map<string, RawSlotRow[]>();
      for (const s of slots) {
        if (s.status === "active") {
          const list = activeSlotsByUser.get(s.user_id);
          if (list) list.push(s);
          else activeSlotsByUser.set(s.user_id, [s]);
        }
      }

      const now = new Date();
      const activeGreenCardsByUser = new Map<string, RawSubscriptionRow>();
      for (const sub of subscriptions) {
        if (sub.status === "active" && (!sub.expires_at || new Date(sub.expires_at) > now)) {
          activeGreenCardsByUser.set(sub.user_id, sub);
        }
      }

      const mappedMembers: Member[] = profiles.map((p) => {
        const userSlots = activeSlotsByUser.get(p.id) || [];
        const userGreenCard = activeGreenCardsByUser.get(p.id);
        
        // Comprehensive Green Card verification covering GC- legacy prefixes, AGC- modern prefixes, and DB flags
        const hasGreenCard = Boolean(
          p.is_green_card_holder === true ||
          p.has_greencard === true ||
          userGreenCard ||
          (p.member_id && (p.member_id.startsWith("GC-") || p.member_id.startsWith("AGC-")))
        );

        const programMap: Record<string, { category: string; slots: number; status: string }> = {};
        let totalSlots = 0;
        let liveSlots = 0;
        let legacySlots = 0;

        userSlots.forEach((s) => {
          const category = s.project_category || "Mushroom Village";
          const slotCount = Number(s.slots) || 0;
          totalSlots += slotCount;
          if (s.is_legacy) {
            legacySlots += slotCount;
          } else {
            liveSlots += slotCount;
          }

          if (!programMap[category]) {
            programMap[category] = { category, slots: 0, status: s.status || "active" };
          }
          programMap[category].slots += slotCount;
        });

        return {
          id: p.id,
          full_name: p.full_name || "Unnamed Member",
          email: p.email || (p.phone || p.phone_number ? `Phone: ${p.phone || p.phone_number}` : "No Email"),
          phone: p.phone || p.phone_number || "",
          member_id: p.member_id || "No ID Assigned",
          referral_code: p.referral_code || "",
          referred_by: p.referred_by || "",
          raw_referred_by: p.referred_by || "",
          sponsor_id: p.sponsor_id || undefined,
          has_purchased_starter_pack: Boolean(p.has_purchased_starter_pack),
          is_wealth_creation_active: Boolean(p.is_wealth_creation_active),
          placement_parent_id: p.placement_parent_id || null,
          matrix_depth: p.matrix_depth ?? null,
          matrix_position: p.matrix_position ?? null,
          placement_status: p.placement_status || null,
          role: p.role || "user",
          created_at: p.created_at || "",
          has_green_card: hasGreenCard,
          green_card_expires_at: userGreenCard?.expires_at,
          total_slots: totalSlots,
          live_slots: liveSlots,
          legacy_slots: legacySlots,
          slots_by_program: Object.values(programMap),
          country: p.country || "Nigeria",
          state: p.state || "",
          lga: p.lga || "",
          address: p.address || "",
          is_legacy: Boolean(p.is_legacy),
          advance_debt_balance: Number(p.advance_debt_balance) || 0,
          is_suspended: p.is_suspended === true,
          can_manage_system_configs: p.can_manage_system_configs === true,
          custom_permissions: p.custom_permissions || {},
        };
      });

      const nameById = new Map(mappedMembers.map((m) => [m.id, m.full_name]));
      const memberById = new Map(mappedMembers.map((m) => [m.id, m]));
      const memberByEmail = new Map<string, Member>();
      for (const m of mappedMembers) {
        if (m.email) memberByEmail.set(m.email.toLowerCase(), m);
      }
      const membersWithResolvedNames = mappedMembers.map((m) => ({
        ...m,
        raw_referred_by: m.raw_referred_by || m.referred_by,
        referred_by: nameById.get(m.referred_by) || m.referred_by,
        sponsor_name: m.sponsor_id ? (nameById.get(m.sponsor_id) || m.sponsor_id) : undefined,
        placement_parent_name: m.placement_parent_id ? (nameById.get(m.placement_parent_id) || m.placement_parent_id) : undefined,
      }));

      setMembers(membersWithResolvedNames);

      const combinedLogs: PaymentLog[] = [];
      const seenLogKeys = new Set<string>();

      // 1. Live checkout transactions (Paystack, Monnify, Bank Transfer)
      transactions.forEach((tx) => {
        const member =
          (tx.user_id ? memberById.get(tx.user_id) : undefined) ||
          (tx.email ? memberByEmail.get(tx.email.toLowerCase()) : undefined);
        const amt = Number(tx.amount) || 0;
        const cat = (tx.project_category || "").toLowerCase();
        const ref = (tx.transaction_ref || tx.payment_reference || "").toLowerCase();
        const isCombo = cat.includes("combo") || ref.includes("combo") || amt === 15000 || amt === 12000 || amt === 10000;
        const isStarterPack = cat.includes("mushroom power") || ref.includes("sp_") || cat.includes("starter pack");
        const isSlot = !isCombo && !isStarterPack && (cat.includes("slot") || (amt % 5000 === 0 && amt !== 8000));
        const inferredSlots = isCombo ? 1 : isSlot ? Math.floor(amt / 5000) : 0;
        const refKey = tx.transaction_ref || tx.payment_reference || `TX-${tx.id}`;

        let resolvedCategory = tx.project_category;
        if (isCombo) {
          resolvedCategory = amt === 15000
            ? "Green Card (₦2k) + Slot (₦5k) + Mushroom Power (₦8k)"
            : amt === 12000
            ? "Green Card (₦2k) + Slot (₦5k) + Mushroom Power (₦5k)"
            : (tx.project_category || "Starter Combo Bundle");
        } else if (!resolvedCategory) {
          resolvedCategory = amt === 2000 ? "Green Card Membership" : "Farm Operations";
        }

        seenLogKeys.add(refKey);
        combinedLogs.push({
          id: String(tx.id || refKey),
          user_id: tx.user_id || member?.id,
          user_name: member?.full_name,
          user_email: member?.email || tx.email || "Unknown",
          amount: amt,
          project_category: resolvedCategory,
          created_at: tx.created_at || "",
          slots: inferredSlots,
          status: tx.status === "paid" || tx.status === "successful" ? "success" : tx.status || "pending",
          type: "transaction",
          reference: refKey,
          is_legacy: Boolean(tx.is_legacy) || false,
        });
      });

      // 2. Slot subscriptions
      slots.forEach((s) => {
        const member = memberById.get(s.user_id);
        const slotKey = s.id || `SLOT-${Math.random().toString(36).slice(2, 6)}`;
        if (!seenLogKeys.has(slotKey)) {
          seenLogKeys.add(slotKey);
          combinedLogs.push({
            id: slotKey,
            user_email: member?.email || "Unknown",
            amount: s.amount || 0,
            project_category: s.project_category || "Mushroom Village",
            created_at: s.last_payment_date || s.created_at || "",
            slots: s.slots || 0,
            status: s.status || "active",
            type: "slot_subscription",
            is_legacy: Boolean(s.is_legacy) || false,
          });
        }
      });

      // 3. Historical other_payments
      otherPayments.forEach((p) => {
        const member = memberById.get(p.user_id);
        const payKey = p.id || `PAY-${Math.random().toString(36).slice(2, 6)}`;
        if (!seenLogKeys.has(payKey)) {
          seenLogKeys.add(payKey);
          combinedLogs.push({
            id: payKey,
            user_email: member?.email || "Unknown",
            amount: p.amount || 0,
            project_category: p.project_category || "Mushroom Village",
            created_at: p.created_at || "",
            slots: p.slots || 0,
            status: p.status || "success",
            type: "other_payment",
            is_legacy: true,
          });
        }
      });

      combinedLogs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setPaymentLogs(combinedLogs);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to fetch database information.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { members, paymentLogs, loading, error, refetch };
}
