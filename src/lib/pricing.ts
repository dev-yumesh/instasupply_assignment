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

/** Same-day promise: two hours from now, rounded up to the next quarter hour. */
export function estimateDeliverBy(from: Date = new Date()): Date {
  const quarter = 15 * 60 * 1000;
  return new Date(Math.ceil((from.getTime() + 2 * 60 * 60 * 1000) / quarter) * quarter);
}
