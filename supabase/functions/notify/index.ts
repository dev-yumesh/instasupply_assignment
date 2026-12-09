import { HttpError, json, readJson, safeEqual, serve } from "../_shared/http.ts";
import { adminClient, env } from "../_shared/supabase.ts";

/**
 * Called by the deliveries trigger through pg_net (never by the app).
 * Authenticated with a shared secret from Vault; deployed with verify_jwt = false.
 */
type Message = { to: string; title: string; body: string; data: Record<string, string> };

serve(async (req) => {
  const secret = req.headers.get("x-internal-secret") ?? "";
  if (!safeEqual(secret, env("INTERNAL_HOOK_SECRET"))) throw new HttpError(401, "unauthorized");

  const body = await readJson(req);
  const deliveryId = String(body.delivery_id ?? "");
  const event = String(body.event ?? "");

  const db = adminClient();
  const { data: d } = await db
    .from("deliveries")
    .select("id, order_id, driver_id, customer_id, status, items_summary, item_count, dropoff_address, driver_name, pickup_name")
    .eq("id", deliveryId)
    .maybeSingle();
  if (!d) return json({ sent: 0 });

  let recipient: string | null = null;
  let title = "";
  let text = "";
  let data: Record<string, string> = {};

  switch (event) {
    case "assigned":
      recipient = d.driver_id;
      title = "New delivery";
      text = d.pickup_name
        ? `Pick up at ${d.pickup_name} → ${d.dropoff_address}`
        : `${d.item_count} item${d.item_count === 1 ? "" : "s"} to ${d.dropoff_address}`;
      data = { type: "delivery", deliveryId: d.id };
      break;
    case "picked_up":
      recipient = d.customer_id;
      title = "Materials on the way";
      text = `${d.driver_name ?? "Your driver"} picked up your materials${d.pickup_name ? ` from ${d.pickup_name}` : ""}. Track it live.`;
      data = { type: "order", orderId: d.order_id };
      break;
    case "delivered":
      recipient = d.customer_id;
      title = "Delivered";
      text = "Your materials were dropped off at the jobsite.";
      data = { type: "order", orderId: d.order_id };
      break;
    case "cancelled":
      recipient = d.driver_id;
      title = "Delivery cancelled";
      text = `The order for ${d.dropoff_address} was cancelled. No need to pick it up.`;
      data = { type: "delivery", deliveryId: d.id };
      break;
  }
  if (!recipient) return json({ sent: 0 });

  const { data: tokens } = await db.from("push_tokens").select("token").eq("user_id", recipient);
  if (!tokens?.length) return json({ sent: 0 });

  const messages = tokens.map((t): Message & Record<string, unknown> => ({
    to: t.token,
    title,
    body: text,
    data,
    sound: "default",
    priority: "high",
    channelId: data.type === "delivery" ? "deliveries" : "orders",
  }));

  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers,
    body: JSON.stringify(messages),
  });
  const result = await res.json().catch(() => ({}));

  // Drop tokens Expo says are dead
  const tickets: { status: string; details?: { error?: string } }[] = result?.data ?? [];
  const dead = tickets
    .map((t, i) => (t.status === "error" && t.details?.error === "DeviceNotRegistered" ? tokens[i].token : null))
    .filter((t): t is string => !!t);
  if (dead.length) await db.from("push_tokens").delete().in("token", dead);

  return json({ sent: messages.length - dead.length });
});
