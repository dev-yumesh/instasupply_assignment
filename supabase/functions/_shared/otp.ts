import { HttpError } from "./http.ts";
import { adminClient } from "./supabase.ts";

export function normalisePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, "");
  const phone = digits.startsWith("+") ? digits : `+${digits}`;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    throw new HttpError(400, "invalid_phone", "Enter a valid phone number with country code.");
  }
  return phone;
}

export function maskPhone(phone: string): string {
  return phone.length <= 4 ? phone : `${"•".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`;
}

/** At most `max` rows of `kind` for this user in the last `minutes`. */
export async function checkRateLimit(userId: string, kind: "send" | "verify_fail", max: number, minutes: number) {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count, error } = await adminClient()
    .from("otp_attempts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", kind)
    .gte("created_at", since);
  if (error) throw new HttpError(500, "internal_error");
  if ((count ?? 0) >= max) {
    throw new HttpError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.");
  }
}
