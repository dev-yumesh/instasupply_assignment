import { requireOptionalNativeModule } from "expo";
import * as Location from "expo-location";

type Point = { latitude: number; longitude: number };

/**
 * expo-location's newer geocoder (`expo-location/next`) needs no location permission on
 * Android, so typing an address works before the customer has shared their location. Its
 * native module only exists in binaries built with it, so it is loaded only when present:
 * an older dev build falls back to the classic API instead of crashing on import.
 */
const next: typeof import("expo-location/next")["Location"] | null = requireOptionalNativeModule("LocationModuleNext")
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("expo-location/next") as typeof import("expo-location/next")).Location
  : null;

/** First match for an address, or null when nothing matches. Throws when lookup is unavailable. */
export async function geocodeAddress(address: string): Promise<Point | null> {
  if (next) {
    const [hit] = await next.geocode(address);
    return hit ? hit.coordinates : null;
  }
  // Classic API: on Android this throws without location permission; callers treat that as
  // "lookup failed" and let the customer place the pin on the map.
  const [hit] = await Location.geocodeAsync(address);
  return hit ? { latitude: hit.latitude, longitude: hit.longitude } : null;
}

/** One-line address for a point, or null. Never throws. */
export async function addressFor(point: Point): Promise<string | null> {
  try {
    if (next) {
      const [place] = await next.reverseGeocode(point);
      return place?.formattedAddress ?? ([place?.name, place?.city].filter(Boolean).join(", ") || null);
    }
    const [place] = await Location.reverseGeocodeAsync(point);
    if (!place) return null;
    const line = [[place.streetNumber, place.street].filter(Boolean).join(" "), place.city, place.region]
      .filter(Boolean)
      .join(", ");
    return line || null;
  } catch {
    return null;
  }
}
