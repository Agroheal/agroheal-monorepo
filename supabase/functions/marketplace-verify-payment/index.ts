// supabase/functions/marketplace-verify-payment/index.ts
//
// Green Card Marketplace — verifies the 10% upfront escrow payment for a bulk
// order and marks the order paid via the atomic `marketplace_confirm_upfront`
// RPC. Follows the server-side-secret + advisory-lock idempotency pattern of
// `verify-slot-payment`. Secrets never touch the client.
//
// Input:  { reference: string, userId: string, orderId: string }
//   - `reference` is the numeric Flutterwave transaction_id returned on success.
// Output: { success, message, order_id?, held? }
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { reference, userId, orderId } = await req.json();

    if (!reference || !userId || !orderId) {
      return new Response(
        JSON.stringify({ success: false, message: "Missing required fields" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ── Load the order (server-authoritative amounts) ───────────────────────
    const { data: order, error: orderError } = await supabase
      .from("marketplace_orders")
      .select("id, buyer_id, order_number, status, escrow_upfront")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order) {
      return new Response(
        JSON.stringify({ success: false, message: "Order not found" }),
        {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Only the order's own buyer may confirm their payment.
    if (order.buyer_id !== userId) {
      return new Response(
        JSON.stringify({ success: false, message: "Order does not belong to user" }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Already settled — nothing to do (idempotent success).
    if (order.status !== "pending") {
      return new Response(
        JSON.stringify({
          success: true,
          message: "Order already confirmed",
          order_id: order.id,
          status: order.status,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ── Idempotency: advisory lock scoped to this Flutterwave reference ─────
    const hashBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(String(reference)),
    );
    const lockId = new DataView(hashBuffer).getInt32(0, false);

    const { data: lockAcquired } = await supabase.rpc("try_acquire_lock", {
      lock_id: lockId,
    });

    if (!lockAcquired) {
      return new Response(
        JSON.stringify({ success: false, message: "Duplicate request in flight" }),
        {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    let amount = 0;
    let isVerified = false;

    try {
      const verifyUrl = `https://api.flutterwave.com/v3/transactions/${String(reference)}/verify`;
      const flwRes = await fetch(verifyUrl, {
        headers: {
          Authorization: `Bearer ${Deno.env.get("FLUTTERWAVE_SECRET_KEY")}`,
        },
      });

      const flwData = await flwRes.json();

      if (
        flwData.status === "success" &&
        (flwData.data?.status === "successful" ||
          flwData.data?.status === "completed")
      ) {
        isVerified = true;
        amount = Number(flwData.data?.amount ?? 0);
      }
    } finally {
      await supabase.rpc("release_lock", { lock_id: lockId });
    }

    if (!isVerified) {
      return new Response(
        JSON.stringify({ success: false, message: "Payment verification failed" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ── Guard: paid amount must cover the server-computed upfront escrow ────
    const expectedUpfront = Number(order.escrow_upfront ?? 0);
    if (amount + 0.01 < expectedUpfront) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "Paid amount is less than the required upfront escrow",
          expected: expectedUpfront,
          received: amount,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ── Atomic confirm (idempotent): order → paid, escrow HOLD written ──────
    const { data: confirm, error: confirmError } = await supabase.rpc(
      "marketplace_confirm_upfront",
      { p_order_id: order.id, p_flw_ref: String(reference) },
    );

    if (confirmError) throw confirmError;

    // ── Log the payment (non-critical) ──────────────────────────────────────
    try {
      await supabase.from("payment_logs").insert({
        user_id: userId,
        reference: String(reference),
        provider: "flutterwave",
        amount,
        status: "success",
        created_at: new Date().toISOString(),
      });
    } catch (logErr) {
      console.error("Payment log failed (non-critical):", logErr);
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: "Marketplace order upfront confirmed",
        order_id: order.id,
        held: confirm?.held ?? expectedUpfront,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    console.error("Edge function error:", err);
    return new Response(
      JSON.stringify({ success: false, message: "Internal server error" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
