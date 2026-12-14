// supabase/functions/marketplace-verify-payment/index.ts
//
// Green Card Marketplace — verifies a buyer's Flutterwave payment with the
// server-side secret, then records it through a service-role-only RPC.
//
// Two kinds of payment:
//   { kind: "deposit", groupId, reference }  - the 10% deposit for a whole
//       checkout (one or more vendor orders). tx_ref = MKT_G_<groupId>_<ts>
//       -> marketplace_confirm_deposit
//   { kind: "balance", orderId, reference }  - the remaining balance for one
//       vendor order after the NDC accepted the goods. tx_ref = MKT_B_<orderId>_<ts>
//       -> marketplace_confirm_balance (applies late deductions, pays out)
//
// `reference` is the numeric Flutterwave transaction_id returned on success.
// The buyer is taken from the caller's JWT, never from the request body.
//
// Amounts and order state are checked inside the RPCs, which also make sure a
// payment that arrives too late is credited to the buyer's wallet instead of
// being lost, and that one Flutterwave transaction is only ever used once.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { success: false, message: "Method not allowed" });
  }

  try {
    // ── Caller identity from the JWT ────────────────────────────────────────
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    const callerId = authData?.user?.id;
    if (authError || !callerId) {
      return json(401, { success: false, message: "Sign in required" });
    }

    const body = await req.json().catch(() => ({}));
    const kind = body?.kind;
    const reference = body?.reference;
    const targetId = kind === "deposit" ? body?.groupId : kind === "balance" ? body?.orderId : null;
    if (!reference || !targetId) {
      return json(400, { success: false, message: "Missing required fields" });
    }

    // ── The caller must own what they are paying for ────────────────────────
    const table = kind === "deposit" ? "marketplace_checkout_groups" : "marketplace_orders";
    const { data: target, error: targetError } = await supabase
      .from(table)
      .select("id, buyer_id")
      .eq("id", targetId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!target) return json(404, { success: false, message: "Order not found" });
    if (target.buyer_id !== callerId) {
      return json(403, { success: false, message: "Order does not belong to user" });
    }

    // ── Verify with Flutterwave ─────────────────────────────────────────────
    const flwRes = await fetch(
      `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(reference))}/verify`,
      { headers: { Authorization: `Bearer ${Deno.env.get("FLUTTERWAVE_SECRET_KEY")}` } },
    );
    const flwData = await flwRes.json().catch(() => null);
    const tx = flwData?.data;

    const succeeded =
      flwData?.status === "success" &&
      (tx?.status === "successful" || tx?.status === "completed");
    if (!succeeded) {
      return json(400, { success: false, message: "Payment verification failed" });
    }
    if (String(tx?.currency ?? "").toUpperCase() !== "NGN") {
      return json(400, { success: false, message: "Payment must be in NGN" });
    }

    const prefix = kind === "deposit" ? `MKT_G_${target.id}_` : `MKT_B_${target.id}_`;
    if (!String(tx?.tx_ref ?? "").startsWith(prefix)) {
      return json(400, { success: false, message: "Payment does not belong to this order" });
    }

    // `amount` is what was requested; charged_amount can include fees.
    const amount = Number(tx?.amount ?? 0);
    const paymentRef = String(tx?.id ?? reference);

    // ── Record it atomically (row-locked, idempotent) ───────────────────────
    const { data: result, error: rpcError } =
      kind === "deposit"
        ? await supabase.rpc("marketplace_confirm_deposit", {
            p_group_id: target.id,
            p_payment_reference: paymentRef,
            p_amount_paid: amount,
          })
        : await supabase.rpc("marketplace_confirm_balance", {
            p_order_id: target.id,
            p_payment_reference: paymentRef,
            p_amount_paid: amount,
          });
    if (rpcError) throw rpcError;

    // ── Log the payment (non-critical) ──────────────────────────────────────
    try {
      await supabase.from("payment_logs").insert({
        user_id: callerId,
        reference: paymentRef,
        provider: "flutterwave",
        amount,
        status: result?.success ? "success" : "needs_review",
        created_at: new Date().toISOString(),
      });
    } catch (logErr) {
      console.error("Payment log failed (non-critical):", logErr);
    }

    if (!result?.success) {
      return json(409, {
        success: false,
        message: result?.message ?? "Could not confirm payment",
        status: result?.status,
        due: result?.due,
      });
    }

    return json(200, {
      success: true,
      message: kind === "deposit" ? "Deposit confirmed" : "Balance confirmed",
      status: result?.status,
    });
  } catch (err) {
    console.error("Edge function error:", err);
    return json(500, { success: false, message: "Internal server error" });
  }
});
