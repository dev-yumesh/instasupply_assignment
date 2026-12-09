import { supabase } from "../lib/supabase";
import type { Delivery, DriverLocation, Order, Product } from "../lib/types";

const ORDER_FIELDS = `id, status, subtotal_cents, delivery_fee_cents, total_cents, delivery_address,
  delivery_lat, delivery_lng, cancel_reason, site_notes, deliver_by, created_at, paid_at,
  supplier:suppliers(name, address),
  order_items(id, product_name, emoji, qty, unit_price_cents, line_total_cents),
  payments(status, refund_id),
  deliveries(id, order_id, driver_id, status, customer_name, driver_name, dropoff_address, dropoff_lat,
    dropoff_lng, items_summary, item_count, pickup_name, pickup_address, pickup_lat, pickup_lng, site_notes,
    deliver_by, assigned_at, picked_up_at, delivered_at, created_at)`;

const DELIVERY_FIELDS = `id, order_id, driver_id, status, customer_name, driver_name, dropoff_address,
  dropoff_lat, dropoff_lng, items_summary, item_count, pickup_name, pickup_address, pickup_lat, pickup_lng,
  site_notes, deliver_by, assigned_at, picked_up_at, delivered_at, created_at`;

// Embedded many-to-one rows (e.g. supplier) come back as objects at runtime; the untyped client infers arrays.
function check<T>(res: { data: unknown; error: { message: string } | null }): T {
  if (res.error) throw new Error("Couldn't load. Pull to refresh.");
  return res.data as T;
}

export async function fetchProducts(): Promise<Product[]> {
  return check(
    await supabase
      .from("products")
      .select("id, name, description, emoji, unit, price_cents, category, supplier_id, supplier:suppliers(id, name, address, lat, lng)")
      .eq("active", true)
      .order("sort_order"),
  );
}

export async function fetchMyOrders(userId: string): Promise<Order[]> {
  return check(
    await supabase
      .from("orders")
      .select(ORDER_FIELDS)
      .eq("customer_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
  );
}

export async function fetchOrder(id: string): Promise<Order | null> {
  return check(await supabase.from("orders").select(ORDER_FIELDS).eq("id", id).maybeSingle());
}

export async function fetchDriverDeliveries(driverId: string): Promise<Delivery[]> {
  return check(
    await supabase
      .from("deliveries")
      .select(DELIVERY_FIELDS)
      .eq("driver_id", driverId)
      .order("created_at", { ascending: false })
      .limit(50),
  );
}

export async function fetchDelivery(id: string): Promise<Delivery | null> {
  return check(await supabase.from("deliveries").select(DELIVERY_FIELDS).eq("id", id).maybeSingle());
}

export async function fetchDriverLocation(deliveryId: string): Promise<DriverLocation | null> {
  return check(
    await supabase
      .from("driver_locations")
      .select("delivery_id, lat, lng, heading, updated_at")
      .eq("delivery_id", deliveryId)
      .maybeSingle(),
  );
}
