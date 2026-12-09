/** Real implementations of the payment interfaces, backed by Stripe and Postgres. */
import { adminClient } from "./supabase.ts";
import { stripe } from "./stripe.ts";
import { fromDbError } from "./http.ts";
import type { BeginCancelResult, CancelDeps, RefundStatus, SucceededResult, WebhookDeps } from "./payments.ts";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminClient().rpc(fn, args);
  if (error) {
    console.error(`rpc ${fn} failed`, error.message);
    throw fromDbError(error);
  }
  return data as T;
}

const refund = async (pi: string, idempotencyKey: string) => {
  const r = await stripe().refunds.create({ payment_intent: pi }, { idempotencyKey });
  return { id: r.id, status: r.status ?? "pending" };
};

const markRefund = (orderId: string, refundId: string | null, status: RefundStatus, error?: string) =>
  rpc<void>("svc_mark_refund", {
    p_order: orderId,
    p_refund_id: refundId,
    p_status: status,
    p_error: error ?? null,
  });

export const webhookDeps: WebhookDeps = {
  async claimEvent(id, type) {
    const db = adminClient();
    await db.from("stripe_events").upsert({ event_id: id, type }, { onConflict: "event_id", ignoreDuplicates: true });
    const { data, error } = await db.from("stripe_events").select("processed_at").eq("event_id", id).single();
    if (error) throw error;
    // An event that was claimed but never finished (crash mid-way) is processed again;
    // every step below is idempotent.
    return data.processed_at === null;
  },
  async finishEvent(id, result) {
    await adminClient().from("stripe_events").update({ processed_at: new Date().toISOString(), result }).eq(
      "event_id",
      id,
    );
  },
  applySucceeded: (pi, amount, currency) =>
    rpc<SucceededResult>("svc_apply_payment_succeeded", { p_pi: pi, p_amount: amount, p_currency: currency }),
  applyFailed: (pi, err) => rpc<void>("svc_apply_payment_failed", { p_pi: pi, p_error: err }),
  applyRefunded: (pi, refundId) => rpc<void>("svc_apply_refunded", { p_pi: pi, p_refund_id: refundId }),
  refund,
  markRefund,
};

export const cancelDeps: CancelDeps = {
  beginCancel: (orderId, customerId) =>
    rpc<BeginCancelResult>("svc_begin_cancel", { p_order: orderId, p_customer: customerId }),
  async cancelIntent(pi) {
    const r = await stripe().paymentIntents.cancel(pi);
    return r.status;
  },
  refund,
  markRefund,
};
