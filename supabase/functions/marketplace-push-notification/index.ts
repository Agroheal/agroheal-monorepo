import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY")!;
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY")!;
const vapidSubject = Deno.env.get("VAPID_SUBJECT")!;

const supabase = createClient(supabaseUrl, serviceRoleKey);
webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { message: "Method not allowed" });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || token !== serviceRoleKey) {
    return json(401, { message: "Unauthorized" });
  }

  try {
    const body = await req.json();
    const eventId = body?.eventId;
    if (
      typeof eventId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)
    ) {
      return json(400, { message: "Invalid marketplace event" });
    }

    const { data: event, error: eventError } = await supabase
      .from("marketplace_order_events")
      .select("id, order_id, message, actor_id")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event) return json(404, { message: "Marketplace event not found" });

    const { data: order, error: orderError } = await supabase
      .from("marketplace_orders")
      .select("id, order_number, buyer_id, stall_id, ndc_id")
      .eq("id", event.order_id)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return json(404, { message: "Marketplace order not found" });

    const [{ data: stall, error: stallError }, ndcResult] = await Promise.all([
      supabase
        .from("marketplace_stalls")
        .select("owner_id")
        .eq("id", order.stall_id)
        .maybeSingle(),
      order.ndc_id
        ? supabase
            .from("ndc_centres")
            .select("operator_id")
            .eq("id", order.ndc_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (stallError) throw stallError;
    if (ndcResult.error) throw ndcResult.error;

    const recipientIds = [
      order.buyer_id,
      stall?.owner_id,
      ndcResult.data?.operator_id,
    ].filter((id): id is string => Boolean(id && id !== event.actor_id));
    const uniqueRecipientIds = [...new Set(recipientIds)];
    if (uniqueRecipientIds.length === 0) return json(200, { sent: 0 });

    const { data: subscriptions, error: subscriptionsError } = await supabase
      .from("marketplace_push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", uniqueRecipientIds);
    if (subscriptionsError) throw subscriptionsError;

    const deliveries = await Promise.all(
      (subscriptions ?? []).map(async (subscription) => {
        const url =
          subscription.user_id === order.buyer_id
            ? "/dashboard/marketplace/orders"
            : subscription.user_id === stall?.owner_id
              ? "/dashboard/marketplace/my-stall"
              : "/ndc/orders";
        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            JSON.stringify({
              title: `Marketplace update · ${order.order_number}`,
              body: event.message,
              url,
              tag: event.id,
            }),
          );
          return { subscriptionId: subscription.id, stale: false, sent: true };
        } catch (error) {
          const statusCode =
            typeof error === "object" && error !== null && "statusCode" in error
              ? Number(error.statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            const { error: deleteError } = await supabase
              .from("marketplace_push_subscriptions")
              .delete()
              .eq("id", subscription.id);
            if (deleteError) console.error("Could not remove expired push subscription:", deleteError);
            return { subscriptionId: subscription.id, stale: true, sent: false };
          }
          console.error("Marketplace push delivery failed:", error);
          return { subscriptionId: subscription.id, stale: false, sent: false };
        }
      }),
    );

    return json(200, {
      sent: deliveries.filter((delivery) => delivery.sent).length,
      expired: deliveries.filter((delivery) => delivery.stale).length,
    });
  } catch (error) {
    console.error("Marketplace push notification error:", error);
    return json(500, { message: "Could not process marketplace notification" });
  }
});
