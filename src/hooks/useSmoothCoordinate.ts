import { useEffect, useRef, useState } from "react";

type Coord = { latitude: number; longitude: number };

/** Glides a map marker between location updates instead of jumping. */
export function useSmoothCoordinate(target: Coord | null, durationMs = 1200): Coord | null {
  const [current, setCurrent] = useState<Coord | null>(target);
  const from = useRef<Coord | null>(target);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (!target) {
      setCurrent(null);
      from.current = null;
      return;
    }
    const start = from.current ?? target;
    const t0 = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - t0) / durationMs);
      const e = 1 - Math.pow(1 - p, 3); // ease-out cubic
      const next = {
        latitude: start.latitude + (target.latitude - start.latitude) * e,
        longitude: start.longitude + (target.longitude - start.longitude) * e,
      };
      from.current = next;
      setCurrent(next);
      if (p < 1) frame.current = requestAnimationFrame(step);
    };
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(step);
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [target?.latitude, target?.longitude, durationMs]); // eslint-disable-line react-hooks/exhaustive-deps

  return current;
}
