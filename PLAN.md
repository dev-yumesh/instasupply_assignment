# InstaSupply Build Test: Plan

**Stack:** Expo (React Native, TypeScript, dev client) · Supabase (Auth, Postgres + RLS, Realtime, Edge Functions) · Stripe test mode (PaymentSheet + webhooks) · Expo Push over FCM/APNs · `react-native-maps` · local Expo module in Swift and Kotlin for battery status.

**Core rule:** the app holds only the anon key and the user's session. It can **read** what RLS allows. Every **state change** goes through an Edge Function (service role) or a `SECURITY DEFINER` SQL function that checks `auth.uid()`, the caller's role and `aal2`. No client has `UPDATE` on orders, payments or delivery status.

## 1. Database tables and access

All tables have RLS enabled. "Verified" means a JWT with `aal = 'aal2'` (password **and** phone OTP done). Every policy below also requires a verified JWT.

| Table | Purpose | Read | Write |
|---|---|---|---|
| `profiles` (id, role `customer`/`driver`, full_name, phone) | One row per auth user | Own row. A customer can see the name of the driver on their active delivery. | Insert by trigger on signup (role is always `customer`). Users may update only `full_name`. `role` can't be changed by any client. |
| `products` (id, name, price_cents, active) | Short catalogue | Any verified user | Service role only (seed) |
| `orders` (id, customer_id, status, subtotal_cents, delivery_fee_cents, total_cents, currency, stripe_payment_intent_id, timestamps) | One order | Customer: own. Driver: orders on their deliveries. | Edge Functions / SQL functions only |
| `order_items` (order_id, product_id, qty, unit_price_cents) | Price snapshot at order time | Same as parent order | Edge Functions only |
| `payments` (order_id, payment_intent_id, amount_cents, status, refund_id) | What Stripe actually did | Customer: own | Webhook / Edge Functions only |
| `stripe_events` (event_id PK, type, processed_at) | Webhook deduplication | Nobody | Webhook only |
| `deliveries` (id, order_id unique, driver_id, status, timestamps) | Order → driver | Assigned driver, and the customer of the order | Only through `driver_advance_delivery()` (`assigned→picked_up→delivered`, own deliveries only) and system functions |
| `driver_locations` (delivery_id PK, driver_id, lat, lng, heading, updated_at) | Latest position | The delivery's customer, **only while `picked_up`**, and the driver | Driver may upsert only for their own `picked_up` delivery |
| `push_tokens` (user_id, token, platform) | Expo push tokens | Own | Own (insert/delete) |
| `audit_log` | Every status change | Nobody (service role) | Triggers |

Realtime (`postgres_changes`) follows RLS, so a driver receives only their own deliveries and a customer only their own order and driver location.

## 2. How the money moves

1. **Cart → `create-order` Edge Function.** The client sends only `[{product_id, qty}]`. The server checks qty (1–20), active products, and at most 3 open unpaid orders per customer. It **recomputes prices from `products`**, inserts `orders` (`pending_payment`) and `order_items` with snapshot prices, and creates a Stripe PaymentIntent (`amount = total_cents`, CAD, `metadata.order_id`, idempotency key = order id). It returns only the `client_secret` and an ephemeral key.
2. **App** shows the Stripe PaymentSheet. The app's "success" is **not** trusted. The screen shows "Confirming payment…" and waits on Realtime for the order row.
3. **`stripe-webhook` Edge Function** verifies the `Stripe-Signature` header, inserts `event_id` into `stripe_events` (a repeat is ignored), then calls `apply_payment_succeeded(order_id, pi_id, amount)`. That function locks the order row (`FOR UPDATE`) and checks that the amount and currency match. It then sets `paid`, creates the delivery and assigns a driver in **one transaction**.
4. **Assignment:** the active driver with the fewest open deliveries (ties broken by oldest assignment) gets it. If no driver is free, the delivery waits as `unassigned` and is picked up when a driver goes online.
5. **Push:** an insert or assignment on `deliveries` triggers `pg_net` to call the `notify-driver` Edge Function (shared secret header). It sends Expo Push with `data.deliveryId`, and tapping the notification deep-links to `/driver/delivery/{id}`.
6. **Cancel (`cancel-order` Edge Function, customer only):**
   - `pending_payment`: cancel the PaymentIntent, then set the order to `cancelled`.
   - `paid` and the delivery not yet `picked_up`: full Stripe refund (idempotency key `refund-{order_id}`), set the order to `cancelled` and the delivery to `cancelled`, and notify the driver.
   - `picked_up` or later: refused.

### What can go wrong, and how it's handled

| Risk | Handling |
|---|---|
| Client tampers with price, qty or product | Server recomputes everything; client amounts are ignored |
| Fake "payment succeeded" from the client | Only the signed webhook can set `paid` |
| Forged webhook | Signature check (`constructEventAsync`), function rejects unsigned requests |
| Duplicate or out-of-order webhooks | `stripe_events` PK; state changes only move forward; `paid` is applied once |
| Payment succeeds **after** the customer cancelled | Order already `cancelled`, so the webhook issues an automatic refund and logs it |
| Cancel and webhook arrive at the same moment | Both run as SQL functions that take the order row lock, so one runs after the other |
| Double tap on "Pay" / network retry | One PaymentIntent per order (idempotency key); the button is disabled while busy |
| Amount mismatch between Stripe and the order | Not marked paid; flagged in `audit_log` and refunded |
| Card declined / 3-D Secure abandoned | Order stays `pending_payment`; a scheduled job expires orders older than 30 minutes and cancels their PaymentIntents |
| Refund fails at Stripe | Payment marked `refund_pending`; `charge.refunded` webhook confirms; retry is safe because of the idempotency key |
| Webhook delayed | UI keeps "Confirming…" and re-reads the order; nothing is shipped until `paid` |

**Tests (Deno, `supabase/functions/_shared`):** pricing and validation, webhook handling (valid/invalid signature, duplicate event, amount mismatch, succeeded-after-cancel → refund), cancel rules for each status, and the delivery state machine. Stripe and the DB are mocked behind small interfaces. RLS checks run as SQL against the local Supabase.

## 3. Other features

- **Sign in:** email + password (Supabase Auth), then phone OTP via a **Supabase MFA phone factor**. On first sign-in the user enrols their phone; on later sign-ins they get an OTP challenge. Only `aal2` sessions pass RLS. Test phone numbers with fixed codes are set in Auth settings.
- **Roles:** the app routes on `profiles.role` to completely separate Customer and Driver stacks. The server enforces the role in every policy and function.
- **Driver live updates:** a Realtime subscription on `deliveries`, with buttons for "Picked up" and "Delivered".
- **Tracking:** after "Picked up", `expo-location` + `expo-task-manager` start background updates (Android foreground service with a notification; iOS `location` background mode), about every 5 s or 10 m, and upsert `driver_locations`. Updates stop on delivered or cancelled. The customer's map listens over Realtime and animates the marker.
- **Native module `battery-status`** (local Expo module, own Swift and Kotlin code). iOS: `UIDevice.batteryLevel` and `ProcessInfo.isLowPowerModeEnabled`. Android: `BatteryManager.BATTERY_PROPERTY_CAPACITY` and `PowerManager.isPowerSaveMode`. Before "Start/Picked up" the driver gets a warning if the level is below 20% (or low-power mode is on). The simulator reports `-1`, which is shown as "unknown".

## 4. Assumptions (where the brief is open)

1. Currency is **CAD**; a flat delivery fee of $4.99; no tax.
2. **Public sign-up creates customers only.** Driver accounts are created by an admin seed script, because anyone being able to make themselves a driver would be a security hole.
3. Phone OTP is required **at every sign-in** (second factor), not only at sign-up.
4. "Cancel" means a full refund until pickup; after pickup it isn't allowed. There are no partial refunds.
5. Assignment is automatic (fewest active deliveries); drivers can't decline in this version.
6. "On the way" means status `picked_up`. Only then is the location shared, and only the latest position is kept.
7. There is no real pickup or drop-off geocoding. The customer enters a free-text address and a pin dropped on the map.
8. One order is one delivery from one store. Stock is unlimited.
9. Push notifications must work fully on Android (real phone). On iOS they are best-effort, because the simulator and a free Apple account can't fully test them.
10. Test logins use Supabase test phone numbers with fixed OTP codes, which are listed in the README.
11. The backend runs on a Supabase project that is kept active for 14 days (a scheduled keep-alive or paid plan).
