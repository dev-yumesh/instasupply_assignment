/**
 * Display-only copies of the server's pricing rules (private.delivery_fee and
 * private.estimate_deliver_by in SQL). The server always charges what it computes.
 */
export const DELIVERY_FEE_CENTS = 1499;
export const FREE_DELIVERY_FROM_CENTS = 50000;
export const MAX_QTY = 99;

export function deliveryFeeFor(subtotalCents: number): number {
  return subtotalCents >= FREE_DELIVERY_FROM_CENTS ? 0 : DELIVERY_FEE_CENTS;
}

/** Jobsites must be within this distance of the supplier (private.service_radius_km in SQL). */
export const SERVICE_RADIUS_KM = 60;

type LatLng = { latitude: number; longitude: number };

/** Great-circle distance in km (same haversine as private.distance_km). */
export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Same-day promise: two hours from now, rounded up to the next quarter hour. */
export function estimateDeliverBy(from: Date = new Date()): Date {
  const quarter = 15 * 60 * 1000;
  return new Date(Math.ceil((from.getTime() + 2 * 60 * 60 * 1000) / quarter) * quarter);
}
