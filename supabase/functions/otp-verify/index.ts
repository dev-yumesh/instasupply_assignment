import { HttpError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, anonClient, requireCaller } from "../_shared/supabase.ts";
import { checkRateLimit } from "../_shared/otp.ts";

/**
 * Verifies the SMS code with Supabase Auth and, on success, marks the CALLER'S current
 * session (the email+password one) as verified. RLS only lets verified sessions through.
 */
serve(async (req) => {
  const caller = await requireCaller(req, { verified: false });
  const body = await readJson(req);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, "invalid_code", "Enter the 6-digit code.");

  await checkRateLimit(caller.userId, "verify_fail", 5, 15);

  const admin = adminClient();
  const { data: authUser } = await admin.auth.admin.getUserById(caller.userId);
  const phone = authUser.user?.phone ? `+${authUser.user.phone}` : null;
  if (!phone) throw new HttpError(400, "phone_required");

  const { data, error } = await anonClient().auth.verifyOtp({ phone, token: code, type: "sms" });

  if (error || !data.user || data.user.id !== caller.userId) {
    await admin.from("otp_attempts").insert({ user_id: caller.userId, kind: "verify_fail" });
    throw new HttpError(400, "invalid_code", "That code is incorrect or has expired.");
  }

  // The OTP sign-in created a second session we don't need; revoke it.
  if (data.session) {
    await admin.auth.admin.signOut(data.session.access_token, "local").catch(() => {});
  }

  const { error: vErr } = await admin
    .from("verified_sessions")
    .upsert({ session_id: caller.sessionId, user_id: caller.userId }, { onConflict: "session_id" });
  if (vErr) {
    console.error("verified_sessions insert failed", vErr.message);
    throw new HttpError(500, "internal_error");
  }

  return json({ verified: true, role: caller.role });
});
