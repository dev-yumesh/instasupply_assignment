import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

let _admin: SupabaseClient | null = null;

/** Service-role client. Never leaves the server. */
export function adminClient(): SupabaseClient {
  _admin ??= createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _admin;
}

/** A throwaway anon client, used for Supabase Auth OTP calls on the user's behalf. */
export function anonClient(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Caller = {
  userId: string;
  sessionId: string;
  role: "customer" | "driver";
  phone: string | null;
  fullName: string;
};

function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split(".")[1];
  if (!part) throw new HttpError(401, "unauthorized");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  return JSON.parse(atob(b64));
}

/**
 * Authenticates the request with Supabase Auth (getUser validates the token server side),
 * loads the caller's profile, and optionally requires the phone-OTP step to be complete.
 */
export async function requireCaller(req: Request, opts: { verified: boolean }): Promise<Caller> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new HttpError(401, "unauthorized");

  const admin = adminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "unauthorized");

  const claims = decodeJwtPayload(token);
  const sessionId = typeof claims.session_id === "string" ? claims.session_id : "";
  if (!sessionId || claims.sub !== data.user.id) throw new HttpError(401, "unauthorized");

  const { data: profile } = await admin
    .from("profiles")
    .select("role, phone, full_name")
    .eq("id", data.user.id)
    .single();
  if (!profile) throw new HttpError(403, "forbidden");

  if (opts.verified) {
    const { data: v } = await admin
      .from("verified_sessions")
      .select("session_id")
      .eq("session_id", sessionId)
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (!v) throw new HttpError(403, "verification_required", "Please verify your phone number.");
  }

  return {
    userId: data.user.id,
    sessionId,
    role: profile.role,
    phone: profile.phone,
    fullName: profile.full_name,
  };
}
