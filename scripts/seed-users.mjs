#!/usr/bin/env node
/**
 * Creates (or resets) the test accounts: 2 customers and 2 drivers.
 * Drivers get role=driver in app_metadata, which only the service role can set.
 *
 *   node --env-file=.env scripts/seed-users.mjs
 *
 * Needs EXPO_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Never ship the service key in the app.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Set EXPO_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (e.g. in .env).");
  process.exit(1);
}

const PASSWORD = "Instasupply2026";

// Phone numbers match the test_otp map in supabase/config.jsonc
const USERS = [
  { email: "customer1@instasupply.test", name: "Alex Chen", phone: "+15550100001", role: "customer" },
  { email: "customer2@instasupply.test", name: "Maya Patel", phone: "+15550100002", role: "customer" },
  { email: "driver1@instasupply.test", name: "Sam Rivera", phone: "+15550100003", role: "driver" },
  { email: "driver2@instasupply.test", name: "Priya Shah", phone: "+15550100004", role: "driver" },
];

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUser(email) {
  for (let page = 1; page < 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

for (const u of USERS) {
  const attrs = {
    email: u.email,
    password: PASSWORD,
    phone: u.phone,
    email_confirm: true,
    phone_confirm: true,
    user_metadata: { full_name: u.name, phone: u.phone },
    app_metadata: { role: u.role },
  };

  const existing = await findUser(u.email);
  let id;
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, attrs);
    if (error) throw error;
    id = existing.id;
  } else {
    const { data, error } = await admin.auth.admin.createUser(attrs);
    if (error) throw error;
    id = data.user.id;
  }

  // The signup trigger sets role from app_metadata on insert; keep the profile in sync on reruns.
  const { error: pErr } = await admin
    .from("profiles")
    .update({ role: u.role, full_name: u.name, phone: u.phone, is_online: true })
    .eq("id", id);
  if (pErr) throw pErr;

  console.log(`${existing ? "updated" : "created"}  ${u.role.padEnd(8)} ${u.email}  ${u.phone}`);
}

console.log(`\nPassword for all test accounts: ${PASSWORD}`);
