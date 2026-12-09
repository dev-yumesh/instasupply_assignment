import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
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
  refreshProfile: () => Promise<void>;
  markVerified: () => void;
  signOut: () => Promise<void>;
  /** Hooks other modules use to clean up (push token, location task) before sign-out. */
  registerSignOutHook: (fn: () => Promise<void>) => () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [verified, setVerified] = useState(false);
  const [loadingUser, setLoadingUser] = useState(false);
  const hooks = useRef(new Set<() => Promise<void>>());
  const loadedFor = useRef<string | null>(null);

  const load = useCallback(async (s: Session | null) => {
    if (!s) {
      loadedFor.current = null;
      setProfile(null);
      setVerified(false);
      return;
    }
    const [{ data: p }, { data: v }] = await Promise.all([
      supabase.from("profiles").select("id, role, full_name, phone, is_online").eq("id", s.user.id).maybeSingle(),
      supabase.rpc("is_verified"),
    ]);
    setProfile((p as Profile) ?? null);
    setVerified(v === true);
  }, []);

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
      } else if (event === "SIGNED_IN" && s && loadedFor.current !== s.user.id) {
        loadedFor.current = s.user.id;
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

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await load(data.session);
  }, [load]);

  const signOut = useCallback(async () => {
    for (const fn of hooks.current) {
      await fn().catch(() => {});
    }
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
    setProfile(null);
    setVerified(false);
    loadedFor.current = null;
  }, []);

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
      refreshProfile,
      markVerified: () => setVerified(true),
      signOut,
      registerSignOutHook,
    }),
    [ready, session, profile, loadingUser, verified, refreshProfile, signOut, registerSignOutHook],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
