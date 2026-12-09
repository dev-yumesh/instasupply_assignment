import { fromDbError, HttpError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, requireCaller } from "../_shared/supabase.ts";
import { stripe } from "../_shared/stripe.ts";
import { CURRENCY, parseCartRequest, priceCart } from "../_shared/payments.ts";

/**
 * Creates an order from product ids + quantities and returns a PaymentIntent client secret.
 * The order is NOT confirmed here; only the Stripe webhook can mark it paid.
 */
serve(async (req) => {
  const caller = await requireCaller(req, { verified: true });
  if (caller.role !== "customer") throw new HttpError(403, "forbidden", "Only customers can place orders.");

  const cart = parseCartRequest(await readJson(req));
  const db = adminClient();

  const { data: products, error: pErr } = await db
    .from("products")
    .select("id, price_cents, active")
    .in("id", cart.items.map((i) => i.product_id));
  if (pErr) throw new HttpError(500, "db_error");
  const priced = priceCart(cart.items, products ?? []);

  const { data: order, error } = await db.rpc("svc_create_order", {
    p_customer: caller.userId,
    p_items: cart.items,
    p_address: cart.address,
    p_lat: cart.lat,
    p_lng: cart.lng,
    p_site_notes: cart.site_notes,
  });
  if (error) throw fromDbError(error)!;

  // Defence in depth: the SQL function priced it again from the catalogue.
  if (order.total_cents !== priced.total_cents) {
    console.error("price mismatch", order.id, order.total_cents, priced.total_cents);
    throw new HttpError(409, "price_changed", "Prices changed. Please review your cart.");
  }

  const intent = await stripe().paymentIntents.create(
    {
      amount: order.total_cents,
      currency: CURRENCY,
      automatic_payment_methods: { enabled: true },
      metadata: { order_id: order.id, customer_id: caller.userId },
      description: `InstaSupply order ${order.id.slice(0, 8)}`,
    },
    { idempotencyKey: `pi-${order.id}` },
  );

  const { error: attachErr } = await db.rpc("svc_attach_payment_intent", {
    p_order: order.id,
    p_pi: intent.id,
    p_amount: order.total_cents,
  });
  if (attachErr) throw fromDbError(attachErr)!;

  return json({
    order_id: order.id,
    total_cents: order.total_cents,
    deliver_by: order.deliver_by,
    client_secret: intent.client_secret,
  });
});
