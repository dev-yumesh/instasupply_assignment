import { HttpError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, anonClient, requireCaller } from "../_shared/supabase.ts";
import { checkRateLimit, maskPhone, normalisePhone } from "../_shared/otp.ts";

/**
 * Step 2 of sign-in. Called with the session from email+password.
 * Sends a Supabase Auth SMS code to the phone number on the account.
 * A phone number from the client is accepted only while the account's phone is not yet confirmed
 * (first sign-in after sign-up), so an attacker holding just the password can't redirect codes.
 */
serve(async (req) => {
  const caller = await requireCaller(req, { verified: false });
  const body = await readJson(req);
  const admin = adminClient();

  await checkRateLimit(caller.userId, "send", 5, 15);

  const { data: authUser, error } = await admin.auth.admin.getUserById(caller.userId);
  if (error || !authUser.user) throw new HttpError(401, "unauthorized");
  const phoneConfirmed = !!authUser.user.phone_confirmed_at;

  let phone = caller.phone;
  if (!phoneConfirmed && typeof body.phone === "string" && body.phone.trim()) {
    phone = normalisePhone(body.phone);
  }
  if (!phone) throw new HttpError(400, "phone_required", "Add a phone number to continue.");

  // Keep auth.users.phone in sync so Supabase Auth can send and verify the code.
  if (!phoneConfirmed && `+${authUser.user.phone ?? ""}` !== phone) {
    const { error: upErr } = await admin.auth.admin.updateUserById(caller.userId, { phone });
    if (upErr) {
      throw new HttpError(409, "phone_in_use", "This phone number is linked to another account.");
    }
    await admin.from("profiles").update({ phone }).eq("id", caller.userId);
  }

  await admin.from("otp_attempts").insert({ user_id: caller.userId, kind: "send" });

  const { error: otpErr } = await anonClient().auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: false },
  });
  if (otpErr) {
    console.error("otp send failed", otpErr.message);
    throw new HttpError(502, "sms_failed", "We couldn't send the code. Please try again shortly.");
  }

  return json({ sent: true, phone_hint: maskPhone(phone) });
});
