import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { HttpError } from "./http.ts";
import {
  type BeginCancelResult,
  canAdvance,
  type CancelDeps,
  cancelOrder,
  DELIVERY_FEE_CENTS,
  deliveryFeeFor,
  FREE_DELIVERY_FROM_CENTS,
  handleStripeEvent,
  parseCartRequest,
  priceCart,
  type StripeEventLike,
  type SucceededResult,
  type WebhookDeps,
} from "./payments.ts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
/** A jobsite pin in Toronto. */
const AT = { lat: 43.65, lng: -79.38 };

const catalogue = [
  { id: P1, price_cents: 249, active: true },
  { id: P2, price_cents: 1099, active: true },
];

function httpCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return e.code;
    throw e;
  }
  return "no_error";
}

// ---------------------------------------------------------------------------
// Cart validation & pricing
// ---------------------------------------------------------------------------
Deno.test("cart: prices come from the catalogue, never from the client", () => {
  const cart = parseCartRequest({
    items: [{ product_id: P1, qty: 2, price_cents: 1 }, { product_id: P2, qty: 1 }],
    ...AT,
    address: "100 King St W, Toronto",
    total_cents: 1,
  });
  const priced = priceCart(cart.items, catalogue);
  assertEquals(priced.subtotal_cents, 2 * 249 + 1099);
  assertEquals(priced.delivery_fee_cents, DELIVERY_FEE_CENTS);
  assertEquals(priced.total_cents, 2 * 249 + 1099 + DELIVERY_FEE_CENTS);
});

Deno.test("cart: duplicate lines are merged", () => {
  const cart = parseCartRequest({
    items: [{ product_id: P1, qty: 2 }, { product_id: P1.toUpperCase(), qty: 3 }],
    ...AT,
    address: "Somewhere 1",
  });
  assertEquals(cart.items, [{ product_id: P1, qty: 5 }]);
});

Deno.test("cart: rejects bad quantities", () => {
  for (const qty of [0, -1, 1.5, 100, "2", null]) {
    assertEquals(
      httpCode(() => parseCartRequest({ items: [{ product_id: P1, qty }], ...AT, address: "abc st" })),
      "invalid_quantity",
    );
  }
});

Deno.test("cart: merged quantity above the limit is rejected", () => {
  assertEquals(
    httpCode(() =>
      parseCartRequest({ items: [{ product_id: P1, qty: 60 }, { product_id: P1, qty: 40 }], ...AT, address: "abc st" })
    ),
    "invalid_quantity",
  );
});

Deno.test("cart: rejects empty, oversized and malformed carts", () => {
  assertEquals(httpCode(() => parseCartRequest({ items: [], ...AT, address: "abc st" })), "invalid_items");
  assertEquals(httpCode(() => parseCartRequest({ ...AT, address: "abc st" })), "invalid_items");
  assertEquals(
    httpCode(() => parseCartRequest({ items: [{ product_id: "1; drop table", qty: 1 }], ...AT, address: "abc st" })),
    "invalid_items",
  );
  const many = Array.from({ length: 21 }, () => ({ product_id: P1, qty: 1 }));
  assertEquals(httpCode(() => parseCartRequest({ items: many, ...AT, address: "abc st" })), "invalid_items");
});

Deno.test("cart: address and coordinates are validated", () => {
  const items = [{ product_id: P1, qty: 1 }];
  const address = "abc st";
  assertEquals(httpCode(() => parseCartRequest({ items, ...AT, address: " " })), "invalid_address");
  assertEquals(httpCode(() => parseCartRequest({ items, address, lat: 91, lng: 0 })), "invalid_location");
  assertEquals(httpCode(() => parseCartRequest({ items, address, lat: 43, lng: -200 })), "invalid_location");
  assertEquals(httpCode(() => parseCartRequest({ items, address, lat: "43.6", lng: "-79.3" })), "invalid_location");
  const ok = parseCartRequest({ items, address, lat: 43.65, lng: -79.38 });
  assertEquals([ok.lat, ok.lng], [43.65, -79.38]);
});

Deno.test("cart: a jobsite pin is required; a typed address alone is not enough", () => {
  const items = [{ product_id: P1, qty: 1 }];
  const address = "45 Front St E, Toronto";
  assertEquals(httpCode(() => parseCartRequest({ items, address })), "location_required");
  assertEquals(httpCode(() => parseCartRequest({ items, address, lat: 43.65 })), "location_required");
  assertEquals(httpCode(() => parseCartRequest({ items, address, lat: null, lng: null })), "location_required");
});

Deno.test("pricing: delivery is free from $500, flat fee below", () => {
  assertEquals(deliveryFeeFor(FREE_DELIVERY_FROM_CENTS - 1), DELIVERY_FEE_CENTS);
  assertEquals(deliveryFeeFor(FREE_DELIVERY_FROM_CENTS), 0);
  assertEquals(deliveryFeeFor(FREE_DELIVERY_FROM_CENTS + 1), 0);

  const big = priceCart([{ product_id: P2, qty: 50 }], catalogue); // 50 × $10.99 = $549.50
  assertEquals(big.delivery_fee_cents, 0);
  assertEquals(big.total_cents, big.subtotal_cents);

  const small = priceCart([{ product_id: P1, qty: 1 }], catalogue);
  assertEquals(small.total_cents, 249 + DELIVERY_FEE_CENTS);
});

Deno.test("cart: site notes are optional, trimmed, length-limited and stripped of control characters", () => {
  const items = [{ product_id: P1, qty: 1 }];
  assertEquals(parseCartRequest({ items, ...AT, address: "abc st" }).site_notes, null);
  assertEquals(parseCartRequest({ items, ...AT, address: "abc st", site_notes: "   " }).site_notes, null);
  assertEquals(
    parseCartRequest({ items, ...AT, address: "abc st", site_notes: " Gate 4412\nCall on arrival\u0007 " }).site_notes,
    "Gate 4412\nCall on arrival",
  );
  assertEquals(
    httpCode(() => parseCartRequest({ items, ...AT, address: "abc st", site_notes: "x".repeat(301) })),
    "invalid_site_notes",
  );
  assertEquals(httpCode(() => parseCartRequest({ items, ...AT, address: "abc st", site_notes: 42 })), "invalid_site_notes");
});

Deno.test("pricing: unknown or inactive product is rejected", () => {
  assertThrows(() => priceCart([{ product_id: "99999999-9999-4999-8999-999999999999", qty: 1 }], catalogue));
  assertThrows(() => priceCart([{ product_id: P1, qty: 1 }], [{ id: P1, price_cents: 249, active: false }]));
});

Deno.test("pricing: integer cents, no floating point drift", () => {
  const priced = priceCart([{ product_id: P1, qty: 3 }], [{ id: P1, price_cents: 10, active: true }]);
  assertEquals(priced.subtotal_cents, 30);
  assertEquals(Number.isInteger(priced.total_cents), true);
});

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------
function fakeWebhook(succeeded: SucceededResult = { result: "paid", order_id: ORDER, delivery_id: "d", driver_id: null }) {
  const calls: string[] = [];
  const processed = new Set<string>();
  const deps: WebhookDeps = {
    claimEvent: (id) => Promise.resolve(!processed.has(id)),
    finishEvent: (id, result) => {
      processed.add(id);
      calls.push(`finish:${result}`);
      return Promise.resolve();
    },
    applySucceeded: (pi, amount, currency) => {
      calls.push(`succeeded:${pi}:${amount}:${currency}`);
      return Promise.resolve(succeeded);
    },
    applyFailed: (pi) => {
      calls.push(`failed:${pi}`);
      return Promise.resolve();
    },
    applyRefunded: (pi, id) => {
      calls.push(`refunded:${pi}:${id}`);
      return Promise.resolve();
    },
    refund: (pi, key) => {
      calls.push(`refund:${pi}:${key}`);
      return Promise.resolve({ id: "re_1", status: "succeeded" });
    },
    markRefund: (order, id, status) => {
      calls.push(`mark:${order}:${id}:${status}`);
      return Promise.resolve();
    },
  };
  return { deps, calls };
}

const succeededEvent = (id = "evt_1"): StripeEventLike => ({
  id,
  type: "payment_intent.succeeded",
  data: { object: { id: "pi_1", amount: 1847, amount_received: 1847, currency: "cad" } },
});

Deno.test("webhook: payment_intent.succeeded marks the order paid", async () => {
  const { deps, calls } = fakeWebhook();
  const result = await handleStripeEvent(succeededEvent(), deps);
  assertEquals(result, "paid");
  assertEquals(calls, ["succeeded:pi_1:1847:cad", "finish:paid"]);
});

Deno.test("webhook: the same event delivered twice is processed once", async () => {
  const { deps, calls } = fakeWebhook();
  await handleStripeEvent(succeededEvent(), deps);
  const second = await handleStripeEvent(succeededEvent(), deps);
  assertEquals(second, "duplicate");
  assertEquals(calls.filter((c) => c.startsWith("succeeded")).length, 1);
});

Deno.test("webhook: payment for a cancelled order is refunded automatically", async () => {
  const { deps, calls } = fakeWebhook({ result: "refund_required", order_id: ORDER });
  const result = await handleStripeEvent(succeededEvent(), deps);
  assertEquals(result, "refunded");
  assertEquals(calls, [
    "succeeded:pi_1:1847:cad",
    `refund:pi_1:refund-${ORDER}`,
    `mark:${ORDER}:re_1:refunded`,
    "finish:refunded",
  ]);
});

Deno.test("webhook: a failed refund is recorded and the event is left unfinished for Stripe to retry", async () => {
  const { deps, calls } = fakeWebhook({ result: "refund_required", order_id: ORDER });
  deps.refund = () => Promise.reject(new Error("stripe down"));
  await assertRejects(() => handleStripeEvent(succeededEvent(), deps));
  assertEquals(calls.includes(`mark:${ORDER}:null:refund_pending`), true);
  assertEquals(calls.some((c) => c.startsWith("finish")), false);
  // Stripe retries: the refund now works, with the same idempotency key
  deps.refund = (pi, key) => {
    calls.push(`refund:${pi}:${key}`);
    return Promise.resolve({ id: "re_1", status: "succeeded" });
  };
  assertEquals(await handleStripeEvent(succeededEvent(), deps), "refunded");
});

Deno.test("webhook: uses amount_received, so a partial capture can't pass as full", async () => {
  const { deps, calls } = fakeWebhook();
  await handleStripeEvent({
    id: "evt_2",
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_1", amount: 1847, amount_received: 100, currency: "cad" } },
  }, deps);
  assertEquals(calls[0], "succeeded:pi_1:100:cad");
});

Deno.test("webhook: already paid order is a no-op", async () => {
  const { deps, calls } = fakeWebhook({ result: "already_paid", order_id: ORDER });
  assertEquals(await handleStripeEvent(succeededEvent(), deps), "already_paid");
  assertEquals(calls.some((c) => c.startsWith("refund")), false);
});

Deno.test("webhook: payment_failed and charge.refunded are recorded; unknown types ignored", async () => {
  const { deps, calls } = fakeWebhook();
  await handleStripeEvent({
    id: "e1",
    type: "payment_intent.payment_failed",
    data: { object: { id: "pi_9", last_payment_error: { message: "card_declined" } } },
  }, deps);
  await handleStripeEvent({
    id: "e2",
    type: "charge.refunded",
    data: { object: { payment_intent: "pi_9", refunds: { data: [{ id: "re_9" }] } } },
  }, deps);
  const ignored = await handleStripeEvent({ id: "e3", type: "customer.created", data: { object: {} } }, deps);
  assertEquals(ignored, "ignored");
  assertEquals(calls.includes("failed:pi_9"), true);
  assertEquals(calls.includes("refunded:pi_9:re_9"), true);
});

// ---------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------
function fakeCancel(begin: BeginCancelResult) {
  const calls: string[] = [];
  const deps: CancelDeps = {
    beginCancel: () => Promise.resolve(begin),
    cancelIntent: (pi) => {
      calls.push(`cancelIntent:${pi}`);
      return Promise.resolve("canceled");
    },
    refund: (pi, key) => {
      calls.push(`refund:${pi}:${key}`);
      return Promise.resolve({ id: "re_2", status: "succeeded" });
    },
    markRefund: (order, id, status) => {
      calls.push(`mark:${order}:${id}:${status}`);
      return Promise.resolve();
    },
  };
  return { deps, calls };
}

Deno.test("cancel: unpaid order cancels the PaymentIntent, no refund", async () => {
  const { deps, calls } = fakeCancel({ action: "cancel_intent", payment_intent_id: "pi_1" });
  assertEquals(await cancelOrder(ORDER, "u", deps), "cancelled");
  assertEquals(calls, ["cancelIntent:pi_1"]);
});

Deno.test("cancel: if Stripe already captured the money, cancel still succeeds (webhook refunds)", async () => {
  const { deps } = fakeCancel({ action: "cancel_intent", payment_intent_id: "pi_1" });
  deps.cancelIntent = () => Promise.reject(new Error("payment_intent_unexpected_state"));
  assertEquals(await cancelOrder(ORDER, "u", deps), "cancelled");
});

Deno.test("cancel: paid order before pickup is fully refunded with an idempotency key", async () => {
  const { deps, calls } = fakeCancel({ action: "refund", payment_intent_id: "pi_1", delivery_id: null, driver_id: null });
  assertEquals(await cancelOrder(ORDER, "u", deps), "refunded");
  assertEquals(calls, [`refund:pi_1:refund-${ORDER}`, `mark:${ORDER}:re_2:refunded`]);
});

Deno.test("cancel: refund that Stripe reports as pending is stored as refund_pending", async () => {
  const { deps, calls } = fakeCancel({ action: "refund", payment_intent_id: "pi_1", delivery_id: null, driver_id: null });
  deps.refund = () => Promise.resolve({ id: "re_3", status: "pending" });
  assertEquals(await cancelOrder(ORDER, "u", deps), "refund_pending");
  assertEquals(calls, [`mark:${ORDER}:re_3:refund_pending`]);
});

Deno.test("cancel: Stripe outage leaves the order cancelled and refund_pending", async () => {
  const { deps, calls } = fakeCancel({ action: "refund", payment_intent_id: "pi_1", delivery_id: null, driver_id: null });
  deps.refund = () => Promise.reject(new Error("timeout"));
  assertEquals(await cancelOrder(ORDER, "u", deps), "refund_pending");
  assertEquals(calls, [`mark:${ORDER}:null:refund_pending`]);
});

Deno.test("cancel: already cancelled is idempotent", async () => {
  const { deps, calls } = fakeCancel({ action: "none" });
  assertEquals(await cancelOrder(ORDER, "u", deps), "already_cancelled");
  assertEquals(calls, []);
});

Deno.test("cancel: errors from the database (picked up, not owner) propagate", async () => {
  const { deps } = fakeCancel({ action: "none" });
  deps.beginCancel = () => Promise.reject(new HttpError(409, "already_picked_up"));
  await assertRejects(() => cancelOrder(ORDER, "u", deps), HttpError, "already_picked_up");
});

Deno.test("cancel: rejects a malformed order id before touching the database", async () => {
  const { deps } = fakeCancel({ action: "none" });
  await assertRejects(() => cancelOrder("../../etc", "u", deps), HttpError);
});

// ---------------------------------------------------------------------------
// Delivery state machine
// ---------------------------------------------------------------------------
Deno.test("delivery: only assigned→picked_up→delivered is allowed", () => {
  assertEquals(canAdvance("assigned", "picked_up"), true);
  assertEquals(canAdvance("picked_up", "delivered"), true);
  assertEquals(canAdvance("assigned", "delivered"), false);
  assertEquals(canAdvance("delivered", "picked_up"), false);
  assertEquals(canAdvance("cancelled", "picked_up"), false);
  assertEquals(canAdvance("unassigned", "picked_up"), false);
});
