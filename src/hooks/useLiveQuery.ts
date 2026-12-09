import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { supabase } from "../lib/supabase";

type Watch = { table: string; filter?: string };

/**
 * Loads data with `fetcher` and reloads it whenever Supabase Realtime reports a change on any
 * watched table (RLS decides which rows this user is told about), and when the app returns
 * to the foreground (in case events were missed while suspended).
 */
export function useLiveQuery<T>(key: string | null, fetcher: () => Promise<T>, watch: Watch[]) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  const reload = useCallback(async () => {
    try {
      const d = await fetchRef.current();
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load. Pull to refresh.");
    } finally {
      setLoading(false);
    }
  }, []);

  const watchKey = JSON.stringify(watch);

  useEffect(() => {
    if (!key) return;
    setLoading(true);
    reload();

    let timer: ReturnType<typeof setTimeout> | null = null;
    const debounced = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(reload, 150);
    };

    const channel = supabase.channel(`live:${key}:${Math.random().toString(36).slice(2)}`);
    for (const w of JSON.parse(watchKey) as Watch[]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: w.table, ...(w.filter ? { filter: w.filter } : {}) },
        debounced,
      );
    }
    channel.subscribe((status) => {
      // re-sync after (re)connecting
      if (status === "SUBSCRIBED") debounced();
    });

    const appState = AppState.addEventListener("change", (s) => {
      if (s === "active") debounced();
    });

    return () => {
      if (timer) clearTimeout(timer);
      appState.remove();
      supabase.removeChannel(channel);
    };
  }, [key, watchKey, reload]);

  return { data, loading, error, reload };
}
