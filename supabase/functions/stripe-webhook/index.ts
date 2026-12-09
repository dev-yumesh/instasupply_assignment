import { json } from "../_shared/http.ts";
import { env } from "../_shared/supabase.ts";
import { cryptoProvider, stripe } from "../_shared/stripe.ts";
import { handleStripeEvent } from "../_shared/payments.ts";
import { webhookDeps } from "../_shared/deps.ts";

/**
 * The only place an order becomes "paid". Deployed with verify_jwt = false because Stripe
 * calls it; authenticity comes from the Stripe-Signature header instead.
 */
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const signature = req.headers.get("Stripe-Signature");
  if (!signature) return json({ error: "missing_signature" }, 400);

  const body = await req.text();
  let event;
  try {
    event = await stripe().webhooks.constructEventAsync(
      body,
      signature,
      env("STRIPE_WEBHOOK_SECRET"),
      undefined,
      cryptoProvider,
    );
  } catch {
    return json({ error: "invalid_signature" }, 400);
  }

  try {
    const result = await handleStripeEvent(event as never, webhookDeps);
    return json({ received: true, result });
  } catch (err) {
    console.error("webhook processing failed", event.id, err);
    // 500 makes Stripe retry; processing is idempotent.
    return json({ error: "processing_failed" }, 500);
  }
});
