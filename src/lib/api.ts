import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { reportSessionRejected } from "./session-events";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status?: number) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  unauthorized: "Your session has ended. Please sign in again.",
  verification_required: "Please verify your phone number.",
  rate_limited: "Too many attempts. Please wait a few minutes and try again.",
  internal_error: "Something went wrong. Please try again.",
  network: "You appear to be offline. Check your connection and try again.",
};

/** Calls an Edge Function with the user's session and normalises errors into ApiError. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data as T;

  if (error instanceof FunctionsHttpError) {
    let payload: { error?: string; message?: string } = {};
    try {
      payload = await error.context.json();
    } catch {
      // non-JSON error body
    }
    const code = payload.error ?? "internal_error";
    // 401 means Supabase Auth no longer accepts this session (revoked, expired, user removed).
    // The token may still look valid on the phone, so sign out rather than retry forever.
    if (error.context.status === 401) reportSessionRejected();
    const message = payload.message && payload.message !== code ? payload.message : FRIENDLY[code] ?? FRIENDLY.internal_error;
    throw new ApiError(code, message, error.context.status);
  }
  throw new ApiError("network", FRIENDLY.network);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") {
    // Supabase Auth messages are user-facing already
    return err.message;
  }
  return FRIENDLY.internal_error;
}
