-- Every new order needs a jobsite map point within the service area.
--
-- Until now a typed address with no coordinates was accepted, so the driver had no pin to
-- navigate to and the customer's live map had no destination. The app now has the customer
-- confirm a pin; this enforces it in the database, whoever calls svc_create_order.
--
-- The service area is a radius around the supplier that fills the order, because the
-- driver's trip starts there. Existing orders without coordinates are left as they are.

create function private.distance_km(
  p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision
) returns double precision
language sql immutable set search_path = '' as $$
  -- haversine, Earth radius 6371 km
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  ))
$$;

-- Mirrored in src/lib/pricing.ts (SERVICE_RADIUS_KM) so the app can warn before checkout.
create function private.service_radius_km() returns double precision
language sql immutable set search_path = '' as $$ select 60::double precision $$;

create function private.check_jobsite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_supplier public.suppliers;
begin
  if new.delivery_lat is null or new.delivery_lng is null then
    raise exception 'location_required' using errcode = 'P0001';
  end if;

  select * into v_supplier from public.suppliers where id = new.supplier_id;
  if found and private.distance_km(v_supplier.lat, v_supplier.lng, new.delivery_lat, new.delivery_lng)
               > private.service_radius_km() then
    raise exception 'outside_service_area' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger orders_check_jobsite
  before insert on public.orders
  for each row execute function private.check_jobsite();

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on all functions in schema private to service_role;
