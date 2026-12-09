/**
 * Payment logic, kept free of I/O so it can be unit tested.
 * Edge Functions plug real Stripe and database calls into these interfaces.
 */
import { HttpError } from "./http.ts";

export const CURRENCY = "cad";
/** Flat delivery fee below the free-delivery threshold. Mirrors private.delivery_fee() in SQL. */
export const DELIVERY_FEE_CENTS = 1499;
export const FREE_DELIVERY_FROM_CENTS = 50000;
export const MAX_LINES = 20;
export const MAX_QTY = 99;
export const MAX_SITE_NOTES = 300;

export function deliveryFeeFor(subtotalCents: number): number {
  return subtotalCents >= FREE_DELIVERY_FROM_CENTS ? 0 : DELIVERY_FEE_CENTS;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------
export type CartLine = { product_id: string; qty: number };
export type CartRequest = {
  items: CartLine[];
  address: string;
  lat: number;
  lng: number;
  site_notes: string | null;
};

/** Validates untrusted input. Only product ids and quantities are accepted, never prices. */
export function parseCartRequest(body: Record<string, unknown>): CartRequest {
  const raw = body.items;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) {
    throw new HttpError(400, "invalid_items", "Your cart is empty or too large.");
  }

  const merged = new Map<string, number>();
  for (const line of raw) {
    if (typeof line !== "object" || line === null) throw new HttpError(400, "invalid_items");
    const { product_id, qty } = line as Record<string, unknown>;
    if (typeof product_id !== "string" || !UUID.test(product_id)) {
      throw new HttpError(400, "invalid_items");
    }
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      throw new HttpError(400, "invalid_quantity", `Quantities must be between 1 and ${MAX_QTY}.`);
    }
    const id = product_id.toLowerCase();
    merged.set(id, (merged.get(id) ?? 0) + qty);
  }
  for (const qty of merged.values()) {
    if (qty > MAX_QTY) throw new HttpError(400, "invalid_quantity", `Quantities must be between 1 and ${MAX_QTY}.`);
  }

  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (address.length < 3 || address.length > 200) {
    throw new HttpError(400, "invalid_address", "Please enter the jobsite address.");
  }

  // A confirmed map point is required: the driver navigates to it and the customer's live map
  // shows it. The free-text address is only the label the driver reads (unit, gate, lot).
  if (body.lat == null || body.lng == null) {
    throw new HttpError(400, "location_required", "Place the jobsite pin on the map.");
  }
  const lat = typeof body.lat === "number" ? body.lat : NaN;
  const lng = typeof body.lng === "number" ? body.lng : NaN;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new HttpError(400, "invalid_location");
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new HttpError(400, "invalid_location");

  let site_notes: string | null = null;
  if (body.site_notes != null) {
    if (typeof body.site_notes !== "string") throw new HttpError(400, "invalid_site_notes");
    // strip control characters except newlines; notes are shown to the driver as plain text
    const cleaned = body.site_notes.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
    if (cleaned.length > MAX_SITE_NOTES) {
      throw new HttpError(400, "invalid_site_notes", `Site notes can be up to ${MAX_SITE_NOTES} characters.`);
    }
    site_notes = cleaned || null;
  }

  return {
    items: [...merged].map(([product_id, qty]) => ({ product_id, qty })),
    address,
    lat,
    lng,
    site_notes,
  };
}

export type Product = { id: string; price_cents: number; active: boolean };
export type PricedCart = { subtotal_cents: number; delivery_fee_cents: number; total_cents: number };

/** Prices a cart from the catalogue. Integer cents only: no floating point money. */
export function priceCart(items: CartLine[], products: Product[]): PricedCart {
  const byId = new Map(products.map((p) => [p.id.toLowerCase(), p]));
  let subtotal = 0;
  for (const { product_id, qty } of items) {
    const p = byId.get(product_id.toLowerCase());
    if (!p || !p.active) {
      throw new HttpError(400, "unknown_product", "One of the items is no longer available.");
    }
    if (!Number.isInteger(p.price_cents) || p.price_cents <= 0) throw new Error("bad catalogue price");
    subtotal += p.price_cents * qty;
  }
  const fee = deliveryFeeFor(subtotal);
  return {
    subtotal_cents: subtotal,
    delivery_fee_cents: fee,
    total_cents: subtotal + fee,
  };
}

// ---------------------------------------------------------------------------
// Stripe webhook
// ---------------------------------------------------------------------------
export type StripeEventLike = {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
};

export type SucceededResult =
  | { result: "paid"; order_id: string; delivery_id: string; driver_id: string | null }
  | { result: "already_paid"; order_id: string }
  | { result: "refund_required"; order_id: string }
  | { result: "not_found" };

export type RefundStatus = "refund_pending" | "refunded";

export interface WebhookDeps {
  /** Returns false when this event id was already fully processed. */
  claimEvent(id: string, type: string): Promise<boolean>;
  finishEvent(id: string, result: string): Promise<void>;
  applySucceeded(pi: string, amount: number, currency: string): Promise<SucceededResult>;
  applyFailed(pi: string, error: string): Promise<void>;
  applyRefunded(pi: string, refundId: string | null): Promise<void>;
  refund(pi: string, idempotencyKey: string): Promise<{ id: string; status: string }>;
  markRefund(orderId: string, refundId: string | null, status: RefundStatus, error?: string): Promise<void>;
}

export async function handleStripeEvent(event: StripeEventLike, deps: WebhookDeps): Promise<string> {
  const fresh = await deps.claimEvent(event.id, event.type);
  if (!fresh) return "duplicate";

  const obj = event.data.object;
  let result = "ignored";

  switch (event.type) {
    case "payment_intent.succeeded": {
      const pi = String(obj.id);
      const amount = Number(obj.amount_received ?? obj.amount);
      const currency = String(obj.currency ?? "");
      const r = await deps.applySucceeded(pi, amount, currency);
      result = r.result;
      if (r.result === "refund_required") {
        result = await refundOrder(r.order_id, pi, deps);
      }
      break;
    }
    case "payment_intent.payment_failed": {
      const pi = String(obj.id);
      const err = (obj.last_payment_error as { message?: string } | null)?.message ?? "payment_failed";
      await deps.applyFailed(pi, err);
      result = "failed";
      break;
    }
    case "charge.refunded": {
      const pi = typeof obj.payment_intent === "string" ? obj.payment_intent : null;
      if (pi) {
        const refunds = (obj.refunds as { data?: { id: string }[] } | undefined)?.data ?? [];
        await deps.applyRefunded(pi, refunds[0]?.id ?? null);
        result = "refunded";
      }
      break;
    }
  }

  await deps.finishEvent(event.id, result);
  return result;
}

/** Refunds a whole order. The idempotency key makes retries safe: Stripe returns the same refund. */
export async function refundOrder(
  orderId: string,
  pi: string,
  deps: Pick<WebhookDeps, "refund" | "markRefund">,
): Promise<"refunded" | "refund_pending"> {
  try {
    const refund = await deps.refund(pi, `refund-${orderId}`);
    const status: RefundStatus = refund.status === "succeeded" ? "refunded" : "refund_pending";
    await deps.markRefund(orderId, refund.id, status);
    return status;
  } catch (err) {
    await deps.markRefund(orderId, null, "refund_pending", err instanceof Error ? err.message : String(err));
    throw err; // let the caller surface it (webhook → 500 → Stripe retries)
  }
}

// ---------------------------------------------------------------------------
// Customer cancel
// ---------------------------------------------------------------------------
export type BeginCancelResult =
  | { action: "cancel_intent"; payment_intent_id: string | null }
  | { action: "refund"; payment_intent_id: string; delivery_id: string | null; driver_id: string | null }
  | { action: "none" };

export interface CancelDeps {
  beginCancel(orderId: string, customerId: string): Promise<BeginCancelResult>;
  /** Cancels a PaymentIntent. Returns the intent's status after the attempt. */
  cancelIntent(pi: string): Promise<string>;
  refund(pi: string, idempotencyKey: string): Promise<{ id: string; status: string }>;
  markRefund(orderId: string, refundId: string | null, status: RefundStatus, error?: string): Promise<void>;
}

export type CancelOutcome = "cancelled" | "refunded" | "refund_pending" | "already_cancelled";

export async function cancelOrder(orderId: string, customerId: string, deps: CancelDeps): Promise<CancelOutcome> {
  if (!UUID.test(orderId)) throw new HttpError(400, "invalid_order");

  // The DB function takes a row lock and flips the order to cancelled first.
  // From then on a late payment_intent.succeeded webhook sees "cancelled" and refunds.
  const r = await deps.beginCancel(orderId, customerId);

  if (r.action === "none") return "already_cancelled";

  if (r.action === "cancel_intent") {
    if (r.payment_intent_id) {
      try {
        await deps.cancelIntent(r.payment_intent_id);
      } catch {
        // The intent may have just succeeded. That's fine: the webhook will see the
        // cancelled order and refund it automatically.
      }
    }
    return "cancelled";
  }

  try {
    return await refundOrder(orderId, r.payment_intent_id, deps);
  } catch {
    // Order is cancelled and marked refund_pending; Stripe retry via webhook or ops.
    return "refund_pending";
  }
}

// ---------------------------------------------------------------------------
// Delivery state machine (mirrors driver_advance_delivery in SQL)
// ---------------------------------------------------------------------------
export type DeliveryStatus = "unassigned" | "assigned" | "picked_up" | "delivered" | "cancelled";

export function canAdvance(from: DeliveryStatus, to: DeliveryStatus): boolean {
  return (from === "assigned" && to === "picked_up") || (from === "picked_up" && to === "delivered");
}
