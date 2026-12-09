import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { fetchDriverLocation } from "./queries";
import type { DriverLocation } from "../lib/types";

/** Live driver position for one delivery. RLS only returns it while the order is on the way. */
export function useDriverLocation(deliveryId: string | null, enabled: boolean) {
  const [loc, setLoc] = useState<DriverLocation | null>(null);

  useEffect(() => {
    if (!deliveryId || !enabled) {
      setLoc(null);
      return;
    }
    let active = true;
    fetchDriverLocation(deliveryId)
      .then((l) => active && setLoc(l))
      .catch(() => {});

    const channel = supabase
      .channel(`driver-location:${deliveryId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "driver_locations", filter: `delivery_id=eq.${deliveryId}` },
        (payload) => {
          if (payload.eventType === "DELETE") setLoc(null);
          else setLoc(payload.new as DriverLocation);
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [deliveryId, enabled]);

  return loc;
}
