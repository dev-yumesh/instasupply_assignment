export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Wraps a handler: maps HttpError to a JSON error, hides everything else. */
export function serve(handler: (req: Request) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    try {
      return await handler(req);
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ error: err.code, message: err.message }, err.status);
      }
      console.error(err);
      return json({ error: "internal_error" }, 500);
    }
  });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 16_384) throw new HttpError(413, "payload_too_large");
  try {
    const parsed = JSON.parse(text || "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error();
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

/** Constant-time string comparison for shared secrets. */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

/** Maps a Postgres `raise exception 'code'` from our SQL functions to an HTTP error. */
export function fromDbError(error: { message?: string; code?: string } | null): HttpError | null {
  if (!error) return null;
  const known: Record<string, [number, string]> = {
    not_a_customer: [403, "Only customers can place orders."],
    too_many_open_orders: [429, "You have too many unpaid orders. Finish or cancel one first."],
    invalid_items: [400, "Your cart is empty or too large."],
    invalid_quantity: [400, "Quantities must be between 1 and 99."],
    invalid_site_notes: [400, "Site notes can be up to 300 characters."],
    mixed_suppliers: [400, "Each order comes from one supplier. Please split your cart."],
    location_required: [400, "Place the jobsite pin on the map."],
    outside_service_area: [400, "This jobsite is outside our delivery area for this supplier."],
    unknown_product: [400, "One of the items is no longer available."],
    order_not_payable: [409, "This order can no longer be paid."],
    order_not_found: [404, "Order not found."],
    already_picked_up: [409, "This order has already been picked up and can't be cancelled."],
    not_cancellable: [409, "This order can't be cancelled."],
  };
  const msg = error.message ?? "";
  const hit = known[msg];
  if (hit) return new HttpError(hit[0], msg, hit[1]);
  return new HttpError(500, "db_error", "Something went wrong. Please try again.");
}
