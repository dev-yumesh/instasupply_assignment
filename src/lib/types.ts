export type Role = "customer" | "driver";

export type Profile = {
  id: string;
  role: Role;
  full_name: string;
  phone: string | null;
  is_online: boolean;
};

export type Supplier = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
};

export type Product = {
  id: string;
  name: string;
  description: string;
  emoji: string;
  unit: string;
  price_cents: number;
  category: string;
  supplier_id: string | null;
  supplier: Pick<Supplier, "id" | "name" | "address" | "lat" | "lng"> | null;
};

export type OrderStatus = "pending_payment" | "paid" | "picked_up" | "delivered" | "cancelled" | "expired";
export type PaymentStatus = "requires_payment" | "succeeded" | "canceled" | "refund_pending" | "refunded" | "failed";
export type DeliveryStatus = "unassigned" | "assigned" | "picked_up" | "delivered" | "cancelled";

export type OrderItem = {
  id: string;
  product_name: string;
  emoji: string;
  qty: number;
  unit_price_cents: number;
  line_total_cents: number;
};

export type Order = {
  id: string;
  status: OrderStatus;
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  cancel_reason: string | null;
  site_notes: string | null;
  deliver_by: string | null;
  supplier: Pick<Supplier, "name" | "address"> | null;
  created_at: string;
  paid_at: string | null;
  order_items?: OrderItem[];
  payments?: { status: PaymentStatus; refund_id: string | null }[] | { status: PaymentStatus; refund_id: string | null } | null;
  deliveries?: Delivery[] | Delivery | null;
};

export type Delivery = {
  id: string;
  order_id: string;
  driver_id: string | null;
  status: DeliveryStatus;
  customer_name: string;
  driver_name: string | null;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  items_summary: string;
  item_count: number;
  pickup_name: string | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  site_notes: string | null;
  deliver_by: string | null;
  assigned_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  created_at: string;
};

export type DriverLocation = {
  delivery_id: string;
  lat: number;
  lng: number;
  heading: number | null;
  updated_at: string;
};

/** PostgREST returns one-to-one embeds as an object and one-to-many as an array. */
export function one<T>(v: T[] | T | null | undefined): T | null {
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}
