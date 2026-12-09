import { useEffect, useState } from "react";
import { addChangeListener, getStatusAsync, type BatteryStatus as Status } from "../../modules/battery-status";

export const LOW_BATTERY = 0.2;

/** Live battery status from our own native module (Swift / Kotlin). */
export function useBattery() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    let mounted = true;
    getStatusAsync()
      .then((s) => mounted && setStatus(s))
      .catch(() => {});
    const sub = addChangeListener((s) => setStatus(s));
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const known = status != null && status.level >= 0;
  return {
    status,
    known,
    percent: known ? Math.round(status!.level * 100) : null,
    isLow: known && status!.level < LOW_BATTERY && !status!.isCharging,
    isLowPowerMode: status?.isLowPowerMode ?? false,
  };
}

export async function readBattery(): Promise<Status | null> {
  return getStatusAsync().catch(() => null);
}
