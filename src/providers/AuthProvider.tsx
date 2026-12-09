import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isAuthApiError, isAuthSessionMissingError, type Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { onSessionRejected } from "../lib/session-events";
import type { Profile } from "../lib/types";

type AuthState = {
  /** First load from secure storage is done. */
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  /** Profile/verification for the current session is being fetched. */
  loadingUser: boolean;
  /** This session finished the phone OTP step. */
  verified: boolean;
  /** Why the user was signed out without asking (shown on the sign-in screen). */
  notice: string | null;
  clearNotice: () => void;
  refreshProfile: () => Promise<void>;
  markVerified: () => void;
  signOut: () => Promise<void>;
  /** Hooks other modules use to clean up (push token, location task) before sign-out. */
  registerSignOutHook: (fn: () => Promise<void>) => () => void;
};

const AuthContext = createContext<AuthState | null>(null);

const SESSION_ENDED = "Your session has ended. Please sign in again.";

/**
 * True when Supabase Auth itself refused the session: revoked, signed out elsewhere, or the
 * user was removed. A phone that is merely offline gets a retryable fetch error instead,
 * and must stay signed in.
 */
function isSessionRejected(error: unknown): boolean {
  if (isAuthSessionMissingError(error)) return true;
  return isAuthApiError(error) && (error.status === 401 || error.status === 403);
}

/** Cleanup must not hold up sign-out when the network is slow or the token is already dead. */
const withTimeout = (p: Promise<void>, ms: number) =>
  Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, ms))]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [verified, setVerified] = useState(false);
  const [loadingUser, setLoadingUser] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const hooks = useRef(new Set<() => Promise<void>>());
  const loadedFor = useRef<string | null>(null);
  const signingOut = useRef<Promise<void> | null>(null);
  /** Set while this app signs itself out, so SIGNED_OUT from anywhere else can be told apart. */
  const expectingSignOut = useRef(false);

  /**
   * Signs out on this device only. The local session is removed before any network call, so
   * this works offline and with a session the server has already revoked. Other devices of
   * the same user stay signed in. Concurrent calls share one run.
   */
  const signOutLocal = useCallback((reason: string | null): Promise<void> => {
    if (signingOut.current) return signingOut.current;
    expectingSignOut.current = true;
    signingOut.current = (async () => {
      for (const fn of hooks.current) {
        await withTimeout(fn().catch(() => {}), 3000);
      }
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      loadedFor.current = null;
      setSession(null);
      setProfile(null);
      setVerified(false);
      setNotice(reason);
    })().finally(() => {
      signingOut.current = null;
      expectingSignOut.current = false;
    });
    return signingOut.current;
  }, []);

  const load = useCallback(
    async (s: Session | null) => {
      if (!s) {
        loadedFor.current = null;
        setProfile(null);
        setVerified(false);
        return;
      }
      // getUser asks Supabase Auth whether the session still exists. The stored token can
      // look valid on the phone long after the server revoked it.
      const [{ data: p }, { data: v }, { error: userError }] = await Promise.all([
        supabase.from("profiles").select("id, role, full_name, phone, is_online").eq("id", s.user.id).maybeSingle(),
        supabase.rpc("is_verified"),
        supabase.auth.getUser(),
      ]);
      if (isSessionRejected(userError)) {
        await signOutLocal(SESSION_ENDED);
        return;
      }
      setProfile((p as Profile) ?? null);
      setVerified(v === true);
    },
    [signOutLocal],
  );

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      loadedFor.current = data.session?.user.id ?? null;
      await load(data.session).catch(() => {});
      if (active) setReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Token refreshes keep the same session id, so verification and profile stay valid.
      if (event === "SIGNED_OUT") {
        load(null);
        // supabase-js signs out by itself when the server rejects a token refresh.
        if (!expectingSignOut.current) setNotice(SESSION_ENDED);
      } else if (event === "SIGNED_IN" && s && loadedFor.current !== s.user.id) {
        loadedFor.current = s.user.id;
        setNotice(null);
        setLoadingUser(true);
        // Defer: supabase-js recommends not awaiting other calls inside this callback.
        setTimeout(() => {
          load(s)
            .catch(() => {})
            .finally(() => setLoadingUser(false));
        }, 0);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [load]);

  // An Edge Function answered 401: the server no longer accepts this session.
  useEffect(() => onSessionRejected(() => void signOutLocal(SESSION_ENDED)), [signOutLocal]);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await load(data.session);
  }, [load]);

  const signOut = useCallback(() => signOutLocal(null), [signOutLocal]);
  const clearNotice = useCallback(() => setNotice(null), []);

  const registerSignOutHook = useCallback((fn: () => Promise<void>) => {
    hooks.current.add(fn);
    return () => {
      hooks.current.delete(fn);
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      profile,
      loadingUser,
      verified,
      notice,
      clearNotice,
      refreshProfile,
      markVerified: () => setVerified(true),
      signOut,
      registerSignOutHook,
    }),
    [ready, session, profile, loadingUser, verified, notice, clearNotice, refreshProfile, signOut, registerSignOutHook],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
