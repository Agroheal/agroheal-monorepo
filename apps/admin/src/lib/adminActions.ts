import { supabase } from "@/lib/supabaseClient";
import { adminApiClient } from "@/lib/apiClient";
import {
  SETUP_FEE,
  SLOT_FEE,
  SUPPORT_FEE,
  isLegacyMember,
  getGreenCardFee,
} from "@/lib/pricing";
import {
  cleanName,
  cleanEmail,
  normalizePhoneNumber,
  cleanMemberId,
  cleanReferralCode,
  parsePositiveInt,
} from "@shared/dataSanitizers";
import { UserRole, parseUserRole } from "@shared";

export async function assertAuditAuthorized() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Authentication required for administrative actions.");
  }
}

/**
 * High-fidelity audit event recorder. Automatically enriches each event with
 * the authorizing admin's ID, email, role, full name, timestamp, and user agent.
 */
export async function recordAuditEvent(input: {
  action: string;
  entity_type: string;
  entity_id?: string | null;
  payload: Record<string, unknown>;
}): Promise<void> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let adminRole = "admin";
    let adminName = "";
    if (user) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("role, full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (prof) {
        adminRole = prof.role || "admin";
        adminName = prof.full_name || "";
      }
    }

    const enrichedPayload = {
      ...input.payload,
      admin_id: user?.id || null,
      admin_email: user?.email || null,
      admin_name: adminName || (user?.user_metadata as any)?.full_name || null,
      admin_role: adminRole,
      timestamp: new Date().toISOString(),
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
    };

    await supabase.from("audit_events").insert({
      user_id: user?.id || null,
      action: input.action,
      entity_type: input.entity_type,
      entity_id: input.entity_id || null,
      payload: enrichedPayload,
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
    });
  } catch (err) {
    console.warn("Failed to write to audit_events:", err);
  }
}

/**
 * One wrapper per supabase/functions/admin-actions action. Each tries the
 * Edge Function first, then falls back to a direct table write under the
 * anon key (relying on the admin RLS policies) if the function is
 * unreachable (not deployed, network error) — the same resilience pattern
 * the old App.tsx had inlined separately per call site, now consolidated
 * in one place.
 */

type AdminActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      message: string;
      /**
       * true = the Edge Function actually ran and told us exactly why it
       * failed (bad input, duplicate email, etc.) — callers should surface
       * that message directly rather than silently trying the weaker
       * client-side fallback, which would just produce a different,
       * more confusing failure (or a broken half-created record).
       * false = we couldn't reach the function at all (not deployed yet,
       * network error) — falling back to a direct table write is
       * reasonable here.
       */
      definitive: boolean;
    };



async function invokeAdminAction<T = unknown>(
  _action: string,
  _body: Record<string, unknown>,
): Promise<AdminActionResult<T>> {
  // Supabase Edge Function retired per user architectural mandate.
  // Direct client writes and Node.js backend are the single source of truth.
  return { ok: false, message: "Edge function retired; utilizing direct backend operations.", definitive: false };
}

/** Turns a raw Postgrest error into something an admin can actually act on. */
function friendlyDbError(err: unknown, fallback: string): string {
  const pgErr = err as { code?: string; message?: string } | null;
  if (pgErr?.code === "23505") {
    return "A member with this email is already registered.";
  }
  if (pgErr?.code === "23502") {
    return "A required field is missing.";
  }
  return pgErr?.message || fallback;
}

export interface StaffCandidate {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

/**
 * Finds an existing AgroHeal account by email so it can be made Marketplace
 * Staff. Staff must sign up themselves first: the admin portal cannot create
 * a real login (that needs the server).
 */
export async function findAccountByEmail(rawEmail: string): Promise<StaffCandidate | null> {
  const email = cleanEmail(rawEmail);
  if (!email) return null;
  // Case-insensitive exact match: escape the LIKE wildcards % and _ (common in emails).
  const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .ilike("email", pattern)
    .limit(2);
  if (error) throw new Error(friendlyDbError(error, "Could not search for that email."));
  if (!data || data.length === 0) return null;
  if (data.length > 1) throw new Error("More than one account uses this email. Please contact the developer.");
  const row = data[0];
  return {
    id: row.id,
    full_name: row.full_name || "(no name)",
    email: row.email || email,
    role: row.role || "user",
  };
}

/** Gives an existing account the Marketplace Staff role (members only). */
export async function makeMarketplaceStaff(account: StaffCandidate): Promise<void> {
  await assertAuditAuthorized();
  const current = parseUserRole(account.role);
  if (current === UserRole.MARKETPLACE_STAFF) {
    throw new Error(`${account.full_name} is already Marketplace Staff.`);
  }
  if (current !== UserRole.MEMBER) {
    throw new Error(
      `${account.full_name} has the role "${account.role}". Only normal members can be made Marketplace Staff here.`
    );
  }
  const { error } = await supabase
    .from("profiles")
    .update({ role: UserRole.MARKETPLACE_STAFF, updated_at: new Date().toISOString() })
    .eq("id", account.id);
  if (error) throw new Error(friendlyDbError(error, "Could not make this person staff."));

  await recordAuditEvent({
    action: "ASSIGN_MARKETPLACE_STAFF",
    entity_type: "profiles",
    entity_id: account.id,
    payload: { target_email: account.email, target_name: account.full_name, previous_role: account.role },
  });
}

export async function createMember(input: {
  full_name: string;
  email: string;
  phone?: string;
  referral_code?: string;
  role?: string;
}) {
  await assertAuditAuthorized();
  const sanitizedInput = {
    full_name: cleanName(input.full_name),
    email: cleanEmail(input.email),
    phone: input.phone ? normalizePhoneNumber(input.phone) : undefined,
    referral_code: input.referral_code ? cleanReferralCode(input.referral_code) : undefined,
    role: input.role || "member",
  };

  let resultData: { email: string; temp_password: string; member_id?: string; user_id?: string };

  const edgeResult = await invokeAdminAction<{ email: string; temp_password: string; member_id?: string; user_id?: string }>(
    "create_member",
    sanitizedInput,
  );
  if (edgeResult.ok) {
    resultData = edgeResult.data;
  } else if (edgeResult.definitive) {
    throw new Error(edgeResult.message);
  } else {
    // Fallback: Edge Function unreachable — direct profile insert (no auth
    // user created, so the shown temp password won't actually work until
    // the function is deployed or a real password reset is issued).
    const generatedPassword = Math.random().toString(36).slice(-8) + "Ag!9";

    let referrerId: string | null = null;
    if (sanitizedInput.referral_code) {
      const { data: refUser } = await supabase
        .from("profiles")
        .select("id")
        .eq("referral_code", sanitizedInput.referral_code)
        .maybeSingle();
      if (refUser) referrerId = refUser.id;
    }

    const { data: newProfile, error: profErr } = await supabase
      .from("profiles")
      .insert({
        email: sanitizedInput.email,
        full_name: sanitizedInput.full_name,
        phone: sanitizedInput.phone || null,
        referred_by: referrerId,
        role: sanitizedInput.role,
      })
      .select()
      .single();

    if (profErr) throw new Error(friendlyDbError(profErr, "Failed to register member."));

    let generatedMemberId = newProfile?.member_id || "AGC-NEW-2026";
    if (newProfile?.id) {
      try {
        await supabase.rpc("get_or_create_referral_code", { p_user_id: newProfile.id });
        const { data: actRes } = await supabase.rpc("admin_activate_green_card", {
          p_user_id: newProfile.id,
          p_credit_referrer: Boolean(referrerId),
        });
        if (actRes?.member_id) {
          generatedMemberId = actRes.member_id;
        }
      } catch (rpcErr) {
        console.warn("Fallback RPC warning during member setup:", rpcErr);
      }
    }

    resultData = {
      email: sanitizedInput.email,
      temp_password: generatedPassword,
      member_id: generatedMemberId,
      user_id: newProfile?.id,
    };
  }

  // Record Audit Event
  await recordAuditEvent({
    action: "ADMIN_CREATE_MEMBER",
    entity_type: "profiles",
    entity_id: resultData.user_id || resultData.member_id || sanitizedInput.email,
    payload: {
      target_email: sanitizedInput.email,
      target_name: sanitizedInput.full_name,
      target_phone: sanitizedInput.phone || null,
      referral_code: sanitizedInput.referral_code || null,
      member_id: resultData.member_id,
      notes: "Member profile created by Administrator",
    },
  });

  return resultData;
}

export async function resetPassword(input: { user_id: string; email: string }) {
  await assertAuditAuthorized();
  const sanitizedEmail = cleanEmail(input.email);

  try {
    const res = await adminApiClient.admin.setMemberPassword(input.user_id);
    return {
      email: res.email || sanitizedEmail,
      temp_password: res.tempPassword,
    };
  } catch (err: any) {
    console.error("[resetPassword] Failed via backend endpoint:", err);
    throw new Error(err.message || "Failed to reset member password in Supabase Auth.");
  }
}

export async function sendPasswordResetEmail(input: { user_id: string; email: string }) {
  await assertAuditAuthorized();
  const sanitizedEmail = cleanEmail(input.email);
  if (!sanitizedEmail) {
    throw new Error("Member does not have a valid email address.");
  }
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(sanitizedEmail, {
    redirectTo,
  });
  if (error) {
    throw new Error(error.message || "Failed to dispatch password reset email.");
  }

  await recordAuditEvent({
    action: "ADMIN_TRIGGER_PASSWORD_RESET_EMAIL",
    entity_type: "profiles",
    entity_id: input.user_id,
    payload: {
      target_user_id: input.user_id,
      target_email: sanitizedEmail,
      notes: "Password reset link emailed to member by Administrator",
    },
  });

  return { email: sanitizedEmail, success: true };
}

export async function toggleSuspendMember(input: { user_id: string; is_suspended: boolean; reason?: string }) {
  await assertAuditAuthorized();
  const { error } = await supabase
    .from("profiles")
    .update({ is_suspended: input.is_suspended })
    .eq("id", input.user_id);

  if (error) {
    throw new Error(friendlyDbError(error, "Failed to update member suspension status."));
  }

  await recordAuditEvent({
    action: input.is_suspended ? "ADMIN_SUSPEND_MEMBER" : "ADMIN_UNSUSPEND_MEMBER",
    entity_type: "profiles",
    entity_id: input.user_id,
    payload: {
      target_user_id: input.user_id,
      is_suspended: input.is_suspended,
      reason: input.reason || "Administrative directive",
    },
  });

  return { success: true };
}

export async function creditSlots(input: {
  user_id: string;
  slots: number;
  project_category: string;
  transaction_ref?: string;
  payment_date?: string;
  receipt_url?: string;
  notes?: string;
}) {
  await assertAuditAuthorized();
  const safeSlots = parsePositiveInt(input.slots, 1);
  const sanitizedInput = {
    user_id: input.user_id,
    slots: safeSlots,
    project_category: input.project_category,
    transaction_ref: input.transaction_ref?.trim() || `ADMIN_CREDIT_${Date.now()}`,
    payment_date: input.payment_date || new Date().toISOString(),
    receipt_url: input.receipt_url || null,
    notes: input.notes?.trim() || null,
  };

  let targetEmail = "";
  let targetName = "";
  try {
    const { data: prof } = await supabase
      .from("profiles")
      .select("email, full_name")
      .eq("id", input.user_id)
      .maybeSingle();
    if (prof) {
      targetEmail = prof.email || "";
      targetName = prof.full_name || "";
    }
  } catch (err) {
    console.warn("Could not fetch profile for slot audit:", err);
  }

  const edgeResult = await invokeAdminAction("credit_slots", sanitizedInput);
  if (edgeResult.ok) {
    // Edge Function handled the credit
  } else if (edgeResult.definitive) {
    throw new Error(edgeResult.message);
  } else {
    const reference = sanitizedInput.transaction_ref;
    const paymentDate = sanitizedInput.payment_date;

    const { error: slotErr } = await supabase.from("slot_subscriptions").insert({
      user_id: sanitizedInput.user_id,
      amount: sanitizedInput.slots * SLOT_FEE,
      slotprice: SLOT_FEE,
      slots: sanitizedInput.slots,
      status: "active",
      project_category: sanitizedInput.project_category,
      reference: reference,
      last_payment_date: paymentDate,
      next_payment_date: new Date(new Date(paymentDate).setDate(new Date(paymentDate).getDate() + 30)).toISOString(),
    });
    if (slotErr) throw new Error(friendlyDbError(slotErr, "Failed to credit farm slots."));

    // Log in other_payments for audit continuity
    await supabase.from("other_payments").insert([
      {
        user_id: input.user_id,
        payment_type: "farm_setup",
        amount: input.slots * SETUP_FEE,
        months: 1,
        slots: input.slots,
        project_category: input.project_category,
        status: "success",
        transaction_ref: reference,
        metadata: {
          receipt_url: sanitizedInput.receipt_url,
          notes: sanitizedInput.notes,
          payment_date: paymentDate,
        },
      },
      {
        user_id: input.user_id,
        payment_type: "farm_support",
        amount: input.slots * SUPPORT_FEE,
        months: 1,
        slots: input.slots,
        project_category: input.project_category,
        status: "success",
        transaction_ref: reference,
        metadata: {
          receipt_url: sanitizedInput.receipt_url,
          notes: sanitizedInput.notes,
          payment_date: paymentDate,
        },
      },
    ]);
  }

  // Record Admin Audit Event
  await recordAuditEvent({
    action: "MANUAL_SLOT_CREDIT",
    entity_type: "slot_subscriptions",
    entity_id: input.user_id,
    payload: {
      target_user_id: input.user_id,
      target_email: targetEmail,
      target_name: targetName,
      slots: sanitizedInput.slots,
      project_category: sanitizedInput.project_category,
      amount: sanitizedInput.slots * SLOT_FEE,
      setup_fee: sanitizedInput.slots * SETUP_FEE,
      support_fee: sanitizedInput.slots * SUPPORT_FEE,
      transaction_ref: sanitizedInput.transaction_ref,
      payment_date: sanitizedInput.payment_date,
      receipt_url: sanitizedInput.receipt_url,
      notes: sanitizedInput.notes,
    },
  });

  return null;
}

export async function updateMember(input: {
  user_id: string;
  full_name: string;
  email?: string;
  phone: string;
  state?: string;
  lga?: string;
  country?: string;
  address?: string;
  member_id?: string;
  referral_code?: string;
  role: string;
  can_manage_system_configs?: boolean;
  custom_permissions?: Record<string, boolean>;
}) {
  await assertAuditAuthorized();
  const sanitizedInput = {
    user_id: input.user_id,
    full_name: cleanName(input.full_name),
    email: input.email ? cleanEmail(input.email) : undefined,
    phone: normalizePhoneNumber(input.phone),
    state: input.state ? input.state.trim() : undefined,
    lga: input.lga ? input.lga.trim() : undefined,
    country: input.country ? input.country.trim() : undefined,
    address: input.address ? input.address.trim() : undefined,
    member_id: input.member_id ? cleanMemberId(input.member_id) : undefined,
    referral_code: input.referral_code ? cleanReferralCode(input.referral_code) : undefined,
    role: input.role,
    can_manage_system_configs: input.can_manage_system_configs,
    custom_permissions: input.custom_permissions,
  };

  // Fetch previous profile state for detailed audit diff
  let priorProfile: Record<string, unknown> | null = null;
  try {
    const { data } = await supabase
      .from("profiles")
      .select("full_name, email, phone, state, lga, country, address, member_id, referral_code, role, can_manage_system_configs, custom_permissions")
      .eq("id", input.user_id)
      .maybeSingle();
    priorProfile = data;
  } catch (err) {
    console.warn("Could not fetch previous profile for audit diff:", err);
  }

  const edgeResult = await invokeAdminAction("update_member", sanitizedInput);
  if (edgeResult.ok) {
    // Edge function succeeded
  } else if (edgeResult.definitive) {
    throw new Error(edgeResult.message);
  } else {
        // If email was modified, sync to Supabase Auth so member can log in with new email
    if (sanitizedInput.email && sanitizedInput.email !== priorProfile?.email) {
      try {
        await adminApiClient.admin.updateMemberEmail(
          sanitizedInput.user_id,
          sanitizedInput.email,
          "Updated via Admin Member Profile Edit"
        );
      } catch (authEmailErr: any) {
        console.error("[updateMember] Failed to update Auth email:", authEmailErr);
        throw new Error(`Failed to update authentication login email: ${authEmailErr.message}`);
      }
    }

    const updatePayload: Record<string, any> = {
      full_name: sanitizedInput.full_name,
      email: sanitizedInput.email || null,
      phone: sanitizedInput.phone,
      member_id: sanitizedInput.member_id || null,
      role: sanitizedInput.role,
      updated_at: new Date().toISOString(),
    };
    if (typeof sanitizedInput.state !== "undefined") {
      updatePayload.state = sanitizedInput.state || null;
    }
    if (typeof sanitizedInput.lga !== "undefined") {
      updatePayload.lga = sanitizedInput.lga || null;
    }
    if (typeof sanitizedInput.country !== "undefined") {
      updatePayload.country = sanitizedInput.country || null;
    }
    if (typeof sanitizedInput.address !== "undefined") {
      updatePayload.address = sanitizedInput.address || null;
    }
    if (typeof sanitizedInput.can_manage_system_configs === "boolean") {
      updatePayload.can_manage_system_configs = sanitizedInput.can_manage_system_configs;
    }
    if (sanitizedInput.custom_permissions) {
      updatePayload.custom_permissions = sanitizedInput.custom_permissions;
    }

    // Webmaster referral code change with uniqueness check and alias preservation
    if (sanitizedInput.referral_code && sanitizedInput.referral_code !== priorProfile?.referral_code) {
      const { data: dup } = await supabase
        .from("profiles")
        .select("id")
        .ilike("referral_code", sanitizedInput.referral_code)
        .neq("id", sanitizedInput.user_id)
        .maybeSingle();

      if (dup) {
        throw new Error(`Referral code '${sanitizedInput.referral_code}' is already claimed by another member.`);
      }

      updatePayload.referral_code = sanitizedInput.referral_code.toUpperCase();

      const oldCode = priorProfile?.referral_code as string | undefined;
      const currentPerms = (updatePayload.custom_permissions || priorProfile?.custom_permissions || {}) as Record<string, any>;
      const aliases: string[] = Array.isArray(currentPerms.referral_aliases) ? [...currentPerms.referral_aliases] : [];

      if (oldCode && !aliases.includes(oldCode.toUpperCase()) && oldCode.toUpperCase() !== sanitizedInput.referral_code.toUpperCase()) {
        aliases.push(oldCode.toUpperCase());
      }
      currentPerms.referral_aliases = aliases;
      updatePayload.custom_permissions = currentPerms;
    }

    const { error } = await supabase
      .from("profiles")
      .update(updatePayload)
      .eq("id", sanitizedInput.user_id);

    if (error) throw new Error(friendlyDbError(error, "Failed to update member profile."));
  }

  // Record Admin Audit Event with diff
  await recordAuditEvent({
    action: "ADMIN_UPDATE_MEMBER",
    entity_type: "profiles",
    entity_id: input.user_id,
    payload: {
      target_user_id: input.user_id,
      previous_state: priorProfile,
      updated_fields: {
        full_name: sanitizedInput.full_name,
        email: sanitizedInput.email,
        phone: sanitizedInput.phone,
        state: sanitizedInput.state,
        lga: sanitizedInput.lga,
        country: sanitizedInput.country,
        address: sanitizedInput.address,
        member_id: sanitizedInput.member_id,
        referral_code: sanitizedInput.referral_code,
        role: sanitizedInput.role,
        can_manage_system_configs: sanitizedInput.can_manage_system_configs,
        custom_permissions: sanitizedInput.custom_permissions,
      },
    },
  });

  return null;
}

/**
 * 3-tier Green Card Activation with dynamic legacy fee calculation:
 * - DB RPC first (fastest, atomic, applies legacy rules & distributes core driver shares)
 * - Edge Function fallback
 * - Client-side table write fallback
 */
export async function activateGreenCard(input: {
  user_id: string;
  existing_member_id?: string;
  transaction_ref?: string;
  payment_date?: string;
  receipt_url?: string;
  notes?: string;
  amount?: number;
  is_legacy?: boolean;
}) {
  await assertAuditAuthorized();
  let resolvedMemberId = input.existing_member_id || "";
  const txRef = input.transaction_ref?.trim() || `ADMIN_GC_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const paymentDate = input.payment_date || new Date().toISOString();

  // 1. Resolve member's creation date to determine legacy status and fee
  let memberCreatedAt: string | null = null;
  let targetEmail = "";
  let targetName = "";
  try {
    const { data: prof } = await supabase
      .from("profiles")
      .select("created_at, email, full_name, member_id")
      .eq("id", input.user_id)
      .maybeSingle();
    if (prof) {
      memberCreatedAt = prof.created_at;
      targetEmail = prof.email || "";
      targetName = prof.full_name || "";
      if (!resolvedMemberId && prof.member_id) {
        resolvedMemberId = prof.member_id;
      }
    }
  } catch (err) {
    console.warn("Could not fetch profile for legacy check:", err);
  }

  const isLegacy = input.is_legacy !== undefined ? input.is_legacy : isLegacyMember(memberCreatedAt);
  const resolvedAmount = input.amount !== undefined ? input.amount : getGreenCardFee(memberCreatedAt);

  // 2. Call DB RPC
  const { data: rpcRes, error: rpcErr } = await supabase.rpc("admin_activate_green_card", {
    p_user_id: input.user_id,
    p_credit_referrer: true,
    p_amount: resolvedAmount,
    p_tx_ref: txRef,
    p_receipt_url: input.receipt_url || null,
    p_notes: input.notes || null,
  });

  if (!rpcErr && rpcRes?.success) {
    resolvedMemberId = rpcRes.member_id || resolvedMemberId || "Assigned";
  } else {
    const edgeResult = await invokeAdminAction<{ member_id?: string }>("activate_green_card", {
      user_id: input.user_id,
      transaction_ref: txRef,
      payment_date: paymentDate,
      receipt_url: input.receipt_url,
      notes: input.notes,
      amount: resolvedAmount,
      is_legacy: isLegacy,
    });
    if (edgeResult.ok) {
      resolvedMemberId = edgeResult.data.member_id || resolvedMemberId || "Assigned";
    } else if (edgeResult.definitive) {
      throw new Error(edgeResult.message);
    } else {
      const { data: memberId } = await supabase.rpc("get_or_create_green_card_member_id", {
        p_user_id: input.user_id,
        p_join_year: new Date().getFullYear(),
      });
      resolvedMemberId = memberId || resolvedMemberId || "AGC-NEW-2026";

      const oneYearFromNow = new Date();
      oneYearFromNow.setFullYear(oneYearFromNow.getFullYear() + 1);

      await supabase.from("subscriptions").delete().eq("user_id", input.user_id).eq("plan", "green_card");
      const { error: subErr } = await supabase.from("subscriptions").insert({
        user_id: input.user_id,
        plan: "green_card",
        status: "active",
        started_at: paymentDate,
        expires_at: oneYearFromNow.toISOString(),
      });
      if (subErr) throw new Error(friendlyDbError(subErr, "Failed to activate Green Card."));

      // Record payment in other_payments log
      await supabase.from("other_payments").insert({
        user_id: input.user_id,
        payment_type: "green_card_offline",
        amount: resolvedAmount,
        slots: 0,
        project_category: "Green Card Membership (Admin Offline Activation)",
        status: "success",
        transaction_ref: txRef,
        metadata: {
          receipt_url: input.receipt_url || null,
          notes: input.notes || null,
          payment_date: paymentDate,
          is_legacy: isLegacy,
        },
      });
    }
  }

  // 3. Record Admin Audit Event with high fidelity
  await recordAuditEvent({
    action: "MANUAL_GREEN_CARD_ACTIVATION",
    entity_type: "subscriptions",
    entity_id: input.user_id,
    payload: {
      target_user_id: input.user_id,
      target_email: targetEmail,
      target_name: targetName,
      member_id: resolvedMemberId,
      amount: resolvedAmount,
      is_legacy: isLegacy,
      rate_type: isLegacy ? "Legacy Rate (Registered before Sep 6)" : "Standard Rate (Registered from Sep 6)",
      transaction_ref: txRef,
      payment_date: paymentDate,
      receipt_url: input.receipt_url || null,
      notes: input.notes || null,
    },
  });

  return { member_id: resolvedMemberId, amount: resolvedAmount, is_legacy: isLegacy };
}

export async function updateConfig(input: { key: string; value: Record<string, unknown> }) {
  await assertAuditAuthorized();
  const edgeResult = await invokeAdminAction("update_config", input);
  if (edgeResult.ok) {
    // ok
  } else if (edgeResult.definitive) {
    throw new Error(edgeResult.message);
  } else {
    const { error } = await supabase.from("system_configs").upsert({ key: input.key, value: input.value });
    if (error) throw new Error(friendlyDbError(error, "Failed to update policy document."));
  }

  // Record Admin Audit Event
  await recordAuditEvent({
    action: "ADMIN_UPDATE_CONFIG",
    entity_type: "system_configs",
    entity_id: input.key,
    payload: {
      config_key: input.key,
      new_value: input.value,
      notes: "Policy / system configuration updated by Administrator",
    },
  });

  return null;
}
