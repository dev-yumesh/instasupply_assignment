# QuickDrop

A construction-supply delivery app with two roles in one React Native app. A **customer** (a contractor, renovator or homeowner) orders building materials from a local supplier and pays with Stripe in test mode. A **driver** picks the materials up at the supplier and delivers them to the jobsite. The customer **watches the driver live** on a map.

The catalogue has 20 building materials (lumber, drywall, insulation, concrete, plumbing, electrical, fasteners, paint, safety gear) from three fictional Toronto suppliers. Each order comes from one supplier so the driver has a single pickup. Delivery is free from $500 and $14.99 below that, computed on the server.

Stack: Expo (React Native, dev client) · Supabase (Auth, Postgres + RLS, Realtime, Edge Functions, pg_cron, pg_net, Vault) · Stripe PaymentSheet + webhooks · Expo Push (FCM/APNs) · react-native-maps · a native module of our own in Swift and Kotlin.

The design is in [PLAN.md](PLAN.md). Places where the build differs from the plan are listed [below](#changes-from-the-plan).

---

## Test logins

All accounts use the password **`Quickdrop2026`**. The phone codes are fixed test codes: no SMS is sent.

| Role | Email | Phone | OTP code |
|---|---|---|---|
| Customer | customer1@quickdrop.test | +1 555 010 0001 | `123456` |
| Customer | customer2@quickdrop.test | +1 555 010 0002 | `234567` |
| Driver | driver1@quickdrop.test | +1 555 010 0003 | `345678` |
| Driver | driver2@quickdrop.test | +1 555 010 0004 | `456789` |

To create a new customer account in the app, use one of the spare test numbers **+1 555 010 0005 – 0008** (code `000000`). Real numbers need a real SMS provider; see [What's not finished](#whats-not-finished).

Stripe test card: `4242 4242 4242 4242`, any future date, any CVC, any postcode. To test 3-D Secure, use `4000 0025 0000 3155`.

---

## How to trigger a test delivery

1. On phone A, sign in as **driver1** and allow notifications. The driver is online by default.
2. On phone B or the simulator, sign in as **customer1**, add a few materials (all from one supplier), tap **View cart**, enter a jobsite address or tap **Use my current location**, optionally add site notes (gate code, where to drop), then **Pay**.
3. The order screen shows *Confirming payment* until Stripe's webhook reaches the backend. Then the order becomes **Preparing** and is assigned to the online driver with the fewest active deliveries.
4. The driver gets a **push notification** whether the app is open, in the background or closed. Tapping it opens that delivery.
5. The driver sees the supplier pickup, the jobsite, the site notes and the deliver-by time, then taps **Materials picked up · start delivery**. A warning appears first if the battery is below 20% or low-power mode is on. Background location tracking then starts.
6. The customer's order switches to **On the way**, with a live map that keeps updating while the driver's app is in the background.
7. The driver taps **Mark as delivered**. Tracking stops and the customer gets a push notification.

**Cancelling:** the customer can cancel from the order screen any time before pickup. An unpaid order cancels its PaymentIntent. A paid order is refunded in full automatically.

---

## Setup

### 0. Prerequisites
Node 20+ (for `node --env-file`), the Supabase CLI, an Expo/EAS account, a Stripe account in test mode, and a Firebase project (Android push). iOS builds need a Mac with Xcode.

### 1. Install
```bash
npm install            # .npmrc sets legacy-peer-deps
cp .env.example .env   # then fill it in
```

### 2. Supabase
```bash
supabase link --project-ref <ref>
supabase db push --remote                    # 7 migrations: schema+RLS, order flow, notifications+jobs, cancel fix, catalogue+suppliers, qty limit, jobsite pin
supabase config push                         # Auth: SMS provider, test OTP numbers, password policy
```
Store the URL and shared secret that the push trigger uses in **Vault**. Run this in the SQL editor:
```sql
select vault.create_secret('https://<ref>.supabase.co', 'project_url');
select vault.create_secret('<random 64 hex chars>', 'internal_hook_secret');
```
Set the Edge Function secrets and deploy:
```bash
cp supabase/functions/.env.example supabase/functions/.env   # fill in Stripe keys + the same hook secret
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy --use-api
```
Create the test accounts:
```bash
npm run seed:users      # needs SUPABASE_SERVICE_ROLE_KEY in .env (server only, never shipped)
```

### 3. Stripe
In the Dashboard (test mode), go to **Developers → Webhooks → Add endpoint**:
- URL: `https://<ref>.supabase.co/functions/v1/stripe-webhook`
- Events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`

Put the signing secret (`whsec_…`) in `STRIPE_WEBHOOK_SECRET`, put `sk_test_…` in the function secrets, and put `pk_test_…` in `.env`.

### 4. Push notifications (Android)
1. `eas init` creates the Expo project. Put its id in `EAS_PROJECT_ID`. If you link an existing Expo project whose slug is not `quickdrop-assignment`, put that slug in `EXPO_SLUG`. The EAS CLI does not read `.env`, so also set it in the shell before running `eas` commands (PowerShell: `$env:EXPO_SLUG = "<slug>"`).
2. Firebase console → add an Android app with package `com.quickdrop.buildtest` → download `google-services.json` to the repo root. It is gitignored.
3. Firebase → Project settings → Service accounts → generate a key, then upload it with `eas credentials` → Android → *Google Service Account Key for Push Notifications (FCM V1)*.

### 5. Run / build
```bash
npx expo run:android          # dev build on a connected phone
npx expo run:ios              # macOS: simulator
eas build -p android --profile preview   # installable APK
```
EAS builds don't read `.env`. Add the `EXPO_PUBLIC_*`, `GOOGLE_MAPS_API_KEY`, `EAS_PROJECT_ID` and (if set) `EXPO_SLUG` values as EAS environment variables (`eas env:create`), and add `google-services.json` as a file variable named `GOOGLE_SERVICES_JSON`.

### 6. Keep the backend awake
Supabase pauses free-plan projects after about a week without activity. [`.github/workflows/keep-alive.yml`](.github/workflows/keep-alive.yml) sends one database request a day. Add the repository secrets `SUPABASE_URL` and `SUPABASE_ANON_KEY` on GitHub (Settings → Secrets and variables → Actions), then run it once from the Actions tab to check it.

### 7. Tests
```bash
npm run test:payments   # Deno unit tests: pricing, webhook, refunds, cancel, state machine
npm run typecheck
# End-to-end against the deployed backend (OTP, RLS, Stripe, webhook, fees, delivery, refunds)
node --env-file=.env --env-file=supabase/functions/.env scripts/e2e-smoke.mjs
```

---

## Security model (short version)

- **The client can only read.** All writes are revoked from `anon` and `authenticated`. State changes go through `SECURITY DEFINER` RPCs, which check `auth.uid()`, the caller's role and phone verification, or through Edge Functions that use the service role. `svc_*` SQL functions can be executed **only** by the service role.
- **Two factors, enforced in the database.** Signing in with a password alone gives a session that sees nothing. `otp-verify` checks the SMS code with Supabase Auth, then records the caller's `session_id` in `verified_sessions`. Every RLS policy requires `is_verified()`. Signing out or revoking the session deletes the row (FK cascade).
- **Roles can't be self-assigned.** Sign-up always creates a customer. The driver role comes only from `app_metadata`, which only the service role can set.
- **Money:** prices are recomputed on the server from `products`, in integer cents, and checked twice: in TypeScript and in SQL. Only the signed Stripe webhook can mark an order paid. Stripe events are de-duplicated with `stripe_events`. The order row is locked (`FOR UPDATE`) so a cancel and a webhook can't interleave. A payment that arrives for a cancelled or expired order, or with the wrong amount, is refunded automatically. Refunds use idempotency keys.
- **Location privacy:** a customer can read the driver's position only for their own delivery and only while it is `picked_up`. The row is deleted on delivery.
- **Rate limits:** OTP sends (5 per 15 min) and failed checks (5 per 15 min) per user; at most 3 open unpaid orders per customer. Unpaid orders expire after 30 minutes (pg_cron).
- **Secrets:** the app holds only the anon key and the Stripe publishable key. The service key, Stripe secret, webhook secret and hook secret live in Edge Function secrets or Vault.

---

## Changes from the plan

- **Phone OTP is not Supabase's MFA phone factor.** Phone MFA is a paid add-on and the project runs on the free plan. Instead, the code is still sent and checked by **Supabase Auth** (`signInWithOtp` / `verifyOtp`), but server side in Edge Functions, always to the phone number on the account. The result is enforced by RLS through `verified_sessions`.
- **Construction catalogue.** The plan used a generic product list. It now matches a construction-supply delivery business: building materials, suppliers with a pickup address, jobsite notes, a same-day deliver-by estimate (two hours, rounded up to the quarter hour) and the free-over-$500 delivery rule. The fee is computed in SQL (`private.delivery_fee`) and checked again in TypeScript.
- **No customer object or ephemeral key in Stripe.** The PaymentSheet uses only the PaymentIntent client secret, because saved cards weren't needed.
- **Pricing and limits.** The plan's flat $4.99 fee became $14.99, free from $500 (above). Quantities are 1–99 per item, not 1–20, because a framing job needs more than 20 studs. Every layer enforces the same limit: the app, `create-order`, `svc_create_order` and the `order_items` check.
- **Expiring unpaid orders doesn't cancel the PaymentIntent.** The 30-minute job only marks the order `expired`. If the customer still manages to pay for it, the webhook sees the expired order and refunds the payment automatically, so no money is kept for an order that won't ship. The app also cancels the order itself whenever the PaymentSheet is closed or fails.

## What's not finished

- **Real SMS:** the Twilio settings use placeholders, so only the test numbers above receive codes. Setting real Twilio credentials in `supabase/config.jsonc` (from env) enables real numbers.
- **iOS push** has not been tested on a physical iPhone, because that needs a paid Apple developer account for APNs. Android push is the target in the brief.
- **Stuck refunds** (`refund_pending` after a Stripe outage) are retried when Stripe retries the webhook, but there is no admin screen or scheduled retry for a cancel-time refund that failed.
- **Address entry has no autocomplete.** The customer types the address (or uses GPS). The phone's own geocoder places a pin, which the customer can move by tapping the map. Pay stays disabled until there's a pin within 60 km of the supplier, and the server enforces the same rule. Google Places autocomplete would give better suggestions, but it needs a billed API key in the app, so it was left out.
- **No admin or dispatcher UI.** Assignment is automatic only.
- **Not built (common in supply-delivery apps):** quote requests for a material list, store pickup instead of delivery, carts across several suppliers, damage reports after delivery, saved jobsites, and distance-based delivery fees (the fee is flat below $500). The deliver-by time is an estimate, not a scheduled slot.
- Once a phone number has been verified, there is no way to change it in the app.
