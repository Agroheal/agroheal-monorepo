// supabase/functions/marketplace-verify-payment/index.ts
//
// Green Card Marketplace — verifies the 10% upfront escrow payment for a bulk
// order with Flutterwave (server-side secret) and marks the order paid via the
// service-role-only `marketplace_confirm_upfront` RPC.
//
// Input:  { reference: string, orderId: string }
//   - `reference` is the numeric Flutterwave transaction_id returned on success.
//   - The buyer is taken from the caller's JWT (Authorization header), never
//     from the request body.
// Output: { success, message, order_id?, held? }
//
// Checks, in order: caller is signed in and owns the order → order is pending →
// Flutterwave says the transaction succeeded → currency is NGN → tx_ref belongs
// to this order (MKT_<orderId>_…) → amount covers the upfront. The RPC then
// enforces that one Flutterwave transaction can confirm only one order.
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

    const { reference, orderId } = await req.json().catch(() => ({}));
    if (!reference || !orderId) {
      return json(400, { success: false, message: "Missing required fields" });
    }

    // ── Load the order (server-authoritative amounts) ───────────────────────
    const { data: order, error: orderError } = await supabase
      .from("marketplace_orders")
      .select("id, buyer_id, order_number, status, escrow_upfront, payment_reference")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order) return json(404, { success: false, message: "Order not found" });

    if (order.buyer_id !== callerId) {
      return json(403, { success: false, message: "Order does not belong to user" });
    }

    if (order.status !== "pending") {
      const same = order.payment_reference === String(reference);
      return json(same ? 200 : 409, {
        success: same,
        message: same ? "Order already confirmed" : "Order is not awaiting payment",
        order_id: order.id,
        status: order.status,
      });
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

    // The checkout page sets tx_ref = MKT_<orderId>_<timestamp>
    if (!String(tx?.tx_ref ?? "").startsWith(`MKT_${order.id}_`)) {
      return json(400, { success: false, message: "Payment does not belong to this order" });
    }

    // charged_amount can include fees passed to the customer; amount is what
    // was requested for the order.
    const amount = Number(tx?.amount ?? 0);
    const expectedUpfront = Number(order.escrow_upfront ?? 0);
    if (!(amount + 0.01 >= expectedUpfront)) {
      return json(400, {
        success: false,
        message: "Paid amount is less than the required upfront escrow",
        expected: expectedUpfront,
        received: amount,
      });
    }

    // ── Atomic confirm: row-locked, idempotent, one payment ⇒ one order ─────
    const { data: confirm, error: confirmError } = await supabase.rpc(
      "marketplace_confirm_upfront",
      {
        p_order_id: order.id,
        p_payment_reference: String(tx?.id ?? reference),
        p_amount_paid: amount,
      },
    );
    if (confirmError) throw confirmError;
    if (!confirm?.success) {
      return json(409, { success: false, message: confirm?.message ?? "Could not confirm order" });
    }

    // ── Log the payment (non-critical) ──────────────────────────────────────
    try {
      await supabase.from("payment_logs").insert({
        user_id: callerId,
        reference: String(tx?.id ?? reference),
        provider: "flutterwave",
        amount,
        status: "success",
        created_at: new Date().toISOString(),
      });
    } catch (logErr) {
      console.error("Payment log failed (non-critical):", logErr);
    }

    return json(200, {
      success: true,
      message: "Marketplace order upfront confirmed",
      order_id: order.id,
      held: confirm?.held ?? expectedUpfront,
    });
  } catch (err) {
    console.error("Edge function error:", err);
    return json(500, { success: false, message: "Internal server error" });
  }
});
