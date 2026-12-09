#!/usr/bin/env node
/**
 * End-to-end smoke test against the deployed backend, using the seeded test accounts.
 *
 *   node --env-file=.env --env-file=supabase/functions/.env scripts/e2e-smoke.mjs
 *
 * Covers: password + OTP sign-in, RLS before/after OTP, order creation with tampered prices,
 * Stripe payment confirmed server-side with a test card, webhook -> paid -> driver assigned,
 * driver pickup / live location / delivered, cross-account access, cancel + refund.
 */
import { createClient } from "@supabase/supabase-js";

const URL_ = process.env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const STRIPE = process.env.STRIPE_SECRET_KEY;
const PASSWORD = "Instasupply2026";
/** A downtown Toronto jobsite, inside every supplier's delivery area. */
const JOBSITE = { lat: 43.6487, lng: -79.3817 };

let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${label}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signIn(email, code, { verify = true } = {}) {
  const sb = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`${email}: ${error.message}`);
  if (verify) {
    const s = await sb.functions.invoke("otp-send", { body: {} });
    if (s.error) throw new Error(`otp-send ${email}: ${await s.error.context?.text?.()}`);
    const v = await sb.functions.invoke("otp-verify", { body: { code } });
    if (v.error) throw new Error(`otp-verify ${email}: ${await v.error.context?.text?.()}`);
  }
  return sb;
}

async function fnError(res) {
  if (!res.error) return null;
  try {
    return (await res.error.context.json()).error;
  } catch {
    return "unknown";
  }
}

async function stripeConfirm(clientSecret) {
  const pi = clientSecret.split("_secret_")[0];
  const res = await fetch(`https://api.stripe.com/v1/payment_intents/${pi}/confirm`, {
    method: "POST",
    headers: { Authorization: `Bearer ${STRIPE}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ payment_method: "pm_card_visa", return_url: "instasupply://done" }),
  });
  return res.json();
}

async function waitFor(fn, label, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await sleep(1500);
  }
  throw new Error(`timed out waiting for: ${label}`);
}

console.log("\nAuth & RLS");
const unverified = await signIn("customer1@instasupply.test", null, { verify: false });
const { data: hidden } = await unverified.from("products").select("id");
ok(hidden?.length === 0, "password-only session sees no products");
const blocked = await unverified.functions.invoke("create-order", { body: {} });
ok((await fnError(blocked)) === "verification_required", "password-only session can't create orders");
const badOtp = await unverified.functions.invoke("otp-verify", { body: { code: "000001" } });
ok((await fnError(badOtp)) === "invalid_code", "wrong OTP is rejected");

const c1 = await signIn("customer1@instasupply.test", "123456");
const c2 = await signIn("customer2@instasupply.test", "234567");
const d1 = await signIn("driver1@instasupply.test", "345678");
const d2 = await signIn("driver2@instasupply.test", "456789");
ok(true, "4 accounts signed in with password + OTP");

const { data: products } = await c1.from("products").select("id, price_cents, supplier_id").order("sort_order");
ok(products?.length > 0, `verified customer sees ${products?.length} products`);

const selfPromote = await c1.from("profiles").update({ role: "driver" }).eq("id", (await c1.auth.getUser()).data.user.id);
ok(!!selfPromote.error, "customer can't change own role");
const directOrder = await c1.from("orders").insert({ customer_id: (await c1.auth.getUser()).data.user.id, subtotal_cents: 1, delivery_fee_cents: 0, total_cents: 1, delivery_address: "x st" });
ok(!!directOrder.error, "customer can't insert orders directly");
const driverOrder = await d1.functions.invoke("create-order", { body: { items: [{ product_id: products[0].id, qty: 1 }], address: "1 Main St" } });
ok((await fnError(driverOrder)) === "forbidden", "driver can't place orders");

// make sure both drivers are online
await d1.rpc("driver_set_online", { p_online: true });
await d2.rpc("driver_set_online", { p_online: true });

console.log("\nOrder & pay");
const items = [
  { product_id: products[0].id, qty: 2, price_cents: 1 },
  { product_id: products[1].id, qty: 1 },
];

const noPin = await c1.functions.invoke("create-order", { body: { items, address: "100 King St W, Toronto" } });
ok((await fnError(noPin)) === "location_required", "order without a jobsite pin is rejected");
const farAway = await c1.functions.invoke("create-order", {
  body: { items, address: "800 Robson St, Vancouver", lat: 49.2827, lng: -123.1207 },
});
ok((await fnError(farAway)) === "outside_service_area", "jobsite outside the delivery area is rejected");

const created = await c1.functions.invoke("create-order", {
  body: {
    items,
    address: "100 King St W, Toronto",
    lat: 43.6487,
    lng: -79.3817,
    total_cents: 1,
    delivery_fee_cents: 0,
    site_notes: "Gate code 4412. Drop at the side door.",
  },
});
ok(!created.error, "order created");
const { order_id, total_cents, client_secret } = created.data;
const subtotal = products[0].price_cents * 2 + products[1].price_cents;
const expected = subtotal + (subtotal >= 50000 ? 0 : 1499);
ok(total_cents === expected, `server ignored client prices and fee (charged ${total_cents}, expected ${expected})`);

const { data: pending } = await c1.from("orders").select("status").eq("id", order_id).single();
ok(pending.status === "pending_payment", "order is pending until Stripe confirms");

const pi = await stripeConfirm(client_secret);
ok(pi.status === "succeeded", `Stripe test payment ${pi.status}`);

const paid = await waitFor(async () => {
  const { data } = await c1.from("orders").select("status, deliveries(id, driver_id, status, driver_name)").eq("id", order_id).single();
  return data?.status === "paid" ? data : null;
}, "webhook to mark the order paid");
const delivery = Array.isArray(paid.deliveries) ? paid.deliveries[0] : paid.deliveries;
ok(delivery?.status === "assigned", `webhook marked paid and assigned to ${delivery?.driver_name}`);

const { data: driverView } = await (delivery.driver_id === (await d1.auth.getUser()).data.user.id ? d1 : d2)
  .from("deliveries").select("pickup_name, pickup_address, site_notes, deliver_by").eq("id", delivery.id).single();
ok(
  !!driverView?.pickup_name && driverView.site_notes === "Gate code 4412. Drop at the side door." && !!driverView.deliver_by,
  `driver sees pickup at ${driverView?.pickup_name}, site notes and deadline`,
);

const otherSupplier = products.find((p) => p.supplier_id !== products[0].supplier_id);
const mixed = await c1.functions.invoke("create-order", {
  body: { items: [{ product_id: products[0].id, qty: 1 }, { product_id: otherSupplier.id, qty: 1 }], address: "1 Bay St, Toronto", ...JOBSITE },
});
ok((await fnError(mixed)) === "mixed_suppliers", "one supplier per order is enforced");

const pricey = products.filter((p) => p.supplier_id === products[0].supplier_id).sort((a, b) => b.price_cents - a.price_cents)[0];
const bigQty = Math.ceil(50000 / pricey.price_cents);
const big = await c1.functions.invoke("create-order", {
  body: { items: [{ product_id: pricey.id, qty: bigQty }], address: "1 Bay St, Toronto", ...JOBSITE },
});
ok(!big.error && big.data.total_cents === pricey.price_cents * bigQty, `free delivery from $500 (charged ${big.data?.total_cents})`);
if (big.data?.order_id) await c1.functions.invoke("cancel-order", { body: { order_id: big.data.order_id } });

const ids = {
  d1: (await d1.auth.getUser()).data.user.id,
  d2: (await d2.auth.getUser()).data.user.id,
};
const mine = delivery.driver_id === ids.d1 ? d1 : d2;
const other = mine === d1 ? d2 : d1;

console.log("\nIsolation");
const { data: c2sees } = await c2.from("orders").select("id").eq("id", order_id);
ok(c2sees.length === 0, "another customer can't see the order");
const { data: otherSees } = await other.from("deliveries").select("id").eq("id", delivery.id);
ok(otherSees.length === 0, "another driver can't see the delivery");
const steal = await other.rpc("driver_advance_delivery", { p_delivery: delivery.id, p_status: "picked_up" });
ok(!!steal.error, "another driver can't change its status");
const c2cancel = await c2.functions.invoke("cancel-order", { body: { order_id } });
ok((await fnError(c2cancel)) === "order_not_found", "another customer can't cancel it");

console.log("\nDeliver & track");
const early = await mine.rpc("driver_update_location", { p_delivery: delivery.id, p_lat: 43.65, p_lng: -79.38 });
ok(!!early.error, "location can't be shared before pickup");
const skip = await mine.rpc("driver_advance_delivery", { p_delivery: delivery.id, p_status: "delivered" });
ok(!!skip.error, "can't skip straight to delivered");
const pick = await mine.rpc("driver_advance_delivery", { p_delivery: delivery.id, p_status: "picked_up" });
ok(!pick.error, "driver marked picked up");
const loc = await mine.rpc("driver_update_location", { p_delivery: delivery.id, p_lat: 43.6501, p_lng: -79.3802, p_heading: 90 });
ok(!loc.error, "driver shared location");
const { data: seen } = await c1.from("driver_locations").select("lat, lng").eq("delivery_id", delivery.id).maybeSingle();
ok(seen?.lat === 43.6501, "customer sees the driver's location");
const { data: c2loc } = await c2.from("driver_locations").select("lat").eq("delivery_id", delivery.id);
ok(c2loc.length === 0, "other customers can't see it");
const lateCancel = await c1.functions.invoke("cancel-order", { body: { order_id } });
ok((await fnError(lateCancel)) === "already_picked_up", "can't cancel after pickup");
const done = await mine.rpc("driver_advance_delivery", { p_delivery: delivery.id, p_status: "delivered" });
ok(!done.error, "driver marked delivered");
const { data: fin } = await c1.from("orders").select("status").eq("id", order_id).single();
ok(fin.status === "delivered", "order is delivered");
const { data: gone } = await c1.from("driver_locations").select("lat").eq("delivery_id", delivery.id);
ok(gone.length === 0, "location removed after delivery");

console.log("\nCancel & refund");
const o2 = await c1.functions.invoke("create-order", { body: { items: [{ product_id: products[2].id, qty: 1 }], address: "1 Yonge St, Toronto", ...JOBSITE } });
const pi2 = await stripeConfirm(o2.data.client_secret);
ok(pi2.status === "succeeded", "second order paid");
await waitFor(async () => {
  const { data } = await c1.from("orders").select("status").eq("id", o2.data.order_id).single();
  return data?.status === "paid";
}, "second order paid via webhook");
const cancel = await c1.functions.invoke("cancel-order", { body: { order_id: o2.data.order_id } });
ok(cancel.data?.outcome === "refunded", `paid order cancelled before pickup → ${cancel.data?.outcome}`);
const { data: refunded } = await c1.from("orders").select("status, payments(status), deliveries(status)").eq("id", o2.data.order_id).single();
const pay2 = Array.isArray(refunded.payments) ? refunded.payments[0] : refunded.payments;
ok(refunded.status === "cancelled" && pay2?.status === "refunded", "order cancelled and payment refunded");

const o3 = await c1.functions.invoke("create-order", { body: { items: [{ product_id: products[3].id, qty: 1 }], address: "2 Bay St, Toronto", ...JOBSITE } });
const cancel3 = await c1.functions.invoke("cancel-order", { body: { order_id: o3.data.order_id } });
ok(cancel3.data?.outcome === "cancelled", "unpaid order cancelled without charge");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
