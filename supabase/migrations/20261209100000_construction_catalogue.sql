-- InstaSupply is a construction-supply marketplace: contractors order building materials from a
-- local supplier and a driver brings them to the jobsite. This migration:
--   * adds suppliers (each order comes from one supplier, so the driver has one pickup point)
--   * replaces the starter catalogue with building materials (old rows are retired, not deleted,
--     because past order_items reference them)
--   * moves the delivery-fee rule into the database: free over $500, otherwise $14.99
--   * adds jobsite notes and an estimated "deliver by" time to orders and deliveries

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------
create table public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text not null,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  created_at  timestamptz not null default now()
);

alter table public.suppliers enable row level security;
revoke all on public.suppliers from anon, authenticated;
grant select on public.suppliers to authenticated;

create policy "suppliers: verified users read"
  on public.suppliers for select to authenticated
  using (public.is_verified());

-- ---------------------------------------------------------------------------
-- New columns
-- ---------------------------------------------------------------------------
alter table public.products
  add column category    text not null default 'General',
  add column supplier_id uuid references public.suppliers (id);

alter table public.orders
  add column supplier_id uuid references public.suppliers (id),
  add column site_notes  text check (site_notes is null or char_length(site_notes) <= 300),
  add column deliver_by  timestamptz;

alter table public.deliveries
  add column pickup_name    text,
  add column pickup_address text,
  add column pickup_lat     double precision,
  add column pickup_lng     double precision,
  add column site_notes     text,
  add column deliver_by     timestamptz;

-- ---------------------------------------------------------------------------
-- Pricing rules (mirrored in supabase/functions/_shared/payments.ts and checked against it)
-- ---------------------------------------------------------------------------
create function private.delivery_fee(p_subtotal integer) returns integer
language sql immutable set search_path = '' as $$
  select case when p_subtotal >= 50000 then 0 else 1499 end
$$;

-- Same-day promise: two hours from now, rounded up to the next quarter hour.
create function private.estimate_deliver_by(p_from timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select to_timestamp(ceil(extract(epoch from p_from + interval '2 hours') / 900) * 900)
$$;

-- ---------------------------------------------------------------------------
-- svc_create_order: the fee is now computed here, never passed in
-- ---------------------------------------------------------------------------
drop function public.svc_create_order(uuid, jsonb, integer, text, double precision, double precision);

create function public.svc_create_order(
  p_customer uuid,
  p_items jsonb,
  p_address text,
  p_lat double precision,
  p_lng double precision,
  p_site_notes text default null
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_subtotal integer;
  v_count integer;
  v_open integer;
  v_lines jsonb;
  v_suppliers integer;
  v_supplier uuid;
  v_fee integer;
  v_notes text := nullif(btrim(coalesce(p_site_notes, '')), '');
begin
  if not exists (select 1 from public.profiles where id = p_customer and role = 'customer') then
    raise exception 'not_a_customer' using errcode = 'P0001';
  end if;

  select count(*) into v_open from public.orders
   where customer_id = p_customer and status = 'pending_payment'
     and created_at > now() - interval '30 minutes';
  if v_open >= 3 then
    raise exception 'too_many_open_orders' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 20 then
    raise exception 'invalid_items' using errcode = 'P0001';
  end if;

  if v_notes is not null and char_length(v_notes) > 300 then
    raise exception 'invalid_site_notes' using errcode = 'P0001';
  end if;

  -- merge duplicate lines, then price from the catalogue
  select jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', qty))
    into v_lines
    from (
      select (i ->> 'product_id')::uuid as product_id, sum((i ->> 'qty')::int)::int as qty
        from jsonb_array_elements(p_items) i
       group by 1
    ) merged;

  if exists (select 1 from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int) where qty < 1 or qty > 99) then
    raise exception 'invalid_quantity' using errcode = 'P0001';
  end if;

  select count(*), coalesce(sum(l.qty * p.price_cents), 0), count(distinct p.supplier_id), min(p.supplier_id::text)::uuid
    into v_count, v_subtotal, v_suppliers, v_supplier
    from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int)
    join public.products p on p.id = l.product_id and p.active;

  if v_count <> jsonb_array_length(v_lines) then
    raise exception 'unknown_product' using errcode = 'P0001';
  end if;

  -- one supplier per order, so the driver has a single pickup point
  if v_suppliers <> 1 then
    raise exception 'mixed_suppliers' using errcode = 'P0001';
  end if;

  v_fee := private.delivery_fee(v_subtotal);

  insert into public.orders (customer_id, subtotal_cents, delivery_fee_cents, total_cents,
                             delivery_address, delivery_lat, delivery_lng,
                             supplier_id, site_notes, deliver_by)
  values (p_customer, v_subtotal, v_fee, v_subtotal + v_fee,
          p_address, p_lat, p_lng,
          v_supplier, v_notes, private.estimate_deliver_by(now()))
  returning * into v_order;

  insert into public.order_items (order_id, product_id, product_name, emoji, qty, unit_price_cents, line_total_cents)
  select v_order.id, p.id, p.name, p.emoji, l.qty, p.price_cents, l.qty * p.price_cents
    from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int)
    join public.products p on p.id = l.product_id;

  perform private.audit('order', v_order.id, 'created', p_customer, jsonb_build_object('total_cents', v_order.total_cents));
  return v_order;
end $$;

revoke all on function public.svc_create_order(uuid, jsonb, text, double precision, double precision, text)
  from public, anon, authenticated;
grant execute on function public.svc_create_order(uuid, jsonb, text, double precision, double precision, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Deliveries copy the pickup point, jobsite notes and deadline from the order
-- (kept denormalised so drivers never read the orders or suppliers tables directly)
-- ---------------------------------------------------------------------------
create function private.fill_delivery_details() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_supplier public.suppliers;
begin
  select * into v_order from public.orders where id = new.order_id;
  if v_order.supplier_id is not null then
    select * into v_supplier from public.suppliers where id = v_order.supplier_id;
    new.pickup_name    := v_supplier.name;
    new.pickup_address := v_supplier.address;
    new.pickup_lat     := v_supplier.lat;
    new.pickup_lng     := v_supplier.lng;
  end if;
  new.site_notes := v_order.site_notes;
  -- never promise a time that has already passed when payment lands late
  new.deliver_by := greatest(v_order.deliver_by, private.estimate_deliver_by(now()));
  return new;
end $$;

create trigger deliveries_fill_details
  before insert on public.deliveries
  for each row execute function private.fill_delivery_details();

-- ---------------------------------------------------------------------------
-- Catalogue (suppliers are fictional)
-- ---------------------------------------------------------------------------
update public.products set active = false;

with s as (
  insert into public.suppliers (name, address, lat, lng) values
    ('Castlefield Building Supply',  '1250 Castlefield Ave, Toronto, ON',        43.7046, -79.4561),
    ('Lakeshore Plumbing & Electric', '2150 Lake Shore Blvd W, Etobicoke, ON',   43.6227, -79.4836),
    ('Danforth Hardware & Paint',     '880 Danforth Ave, Toronto, ON',           43.6797, -79.3445)
  returning id, name
)
insert into public.products (supplier_id, category, name, description, emoji, unit, price_cents, sort_order)
select s.id, v.category, v.name, v.description, v.emoji, v.unit, v.price_cents, v.sort_order
  from (values
    ('Castlefield Building Supply',  'Lumber',              '2×4×8′ SPF Stud',              'Kiln-dried, construction grade',        '🪵', 'each',     498,  1),
    ('Castlefield Building Supply',  'Lumber',              '2×6×10′ SPF Lumber',           'Kiln-dried, construction grade',        '🪵', 'each',    1147,  2),
    ('Castlefield Building Supply',  'Lumber',              '7/16″ OSB Sheathing 4×8′',     'Wall and roof sheathing',               '🪵', 'sheet',   2497,  3),
    ('Castlefield Building Supply',  'Drywall',             '1/2″ Drywall 4×8′',            'Regular gypsum board',                  '⬜', 'sheet',   1847,  4),
    ('Castlefield Building Supply',  'Drywall',             'All-Purpose Joint Compound',   'Ready-mixed, 17 L pail',                '🪣', 'pail',    2798,  5),
    ('Castlefield Building Supply',  'Insulation',          'R-20 Fibreglass Batts',        'For 2×6 walls, covers 40 sq ft',        '🧶', 'bag',     6498,  6),
    ('Castlefield Building Supply',  'Concrete & Masonry',  'Concrete Mix 30 kg',           'General-purpose, 25 MPa',               '🧱', 'bag',      947,  7),
    ('Castlefield Building Supply',  'Concrete & Masonry',  'Type S Mortar Mix 30 kg',      'For brick and block',                   '🧱', 'bag',     1298,  8),
    ('Lakeshore Plumbing & Electric', 'Plumbing',           '1/2″ PEX-A Pipe 100′',         'Hot and cold water lines',              '🚰', 'coil',    5498,  9),
    ('Lakeshore Plumbing & Electric', 'Plumbing',           '1/2″ Brass Ball Valve',        'Full port, push-fit',                   '🔧', 'each',    1247, 10),
    ('Lakeshore Plumbing & Electric', 'Plumbing',           '3″ ABS Pipe 12′',              'Drain, waste and vent',                 '🚰', 'length',  3298, 11),
    ('Lakeshore Plumbing & Electric', 'Electrical',         '14/2 NMD90 Wire 75 m',         'Copper building wire',                  '🔌', 'coil',   10900, 12),
    ('Lakeshore Plumbing & Electric', 'Electrical',         '15A Decora Receptacle',        'Tamper-resistant, white, 10 pack',      '🔌', 'pack',    2498, 13),
    ('Lakeshore Plumbing & Electric', 'Electrical',         '4″ LED Pot Light Kit',         'Slim, dimmable, 6 pack',                '💡', 'pack',    8997, 14),
    ('Danforth Hardware & Paint',     'Fasteners',          '#8 × 2½″ Deck Screws',         'Exterior coated, 5 lb box',             '🔩', 'box',     3998, 15),
    ('Danforth Hardware & Paint',     'Fasteners',          '3″ Framing Nails',             'Bright common, 5 lb box',               '🔩', 'box',     2447, 16),
    ('Danforth Hardware & Paint',     'Paint',              'Interior Eggshell Paint',      'Pure white, 3.78 L',                    '🎨', 'can',     5498, 17),
    ('Danforth Hardware & Paint',     'Paint',              'Painter''s Tape 1.88″',        'Clean release, 3 pack',                 '🎨', 'pack',    1697, 18),
    ('Danforth Hardware & Paint',     'Tools & Safety',     'Nitrile Work Gloves',          'Size L, 12 pairs',                      '🧤', 'pack',    1998, 19),
    ('Danforth Hardware & Paint',     'Tools & Safety',     'Safety Glasses',               'Clear, anti-fog, CSA Z94.3',            '🥽', 'each',     797, 20)
  ) as v(supplier, category, name, description, emoji, unit, price_cents, sort_order)
  join s on s.name = v.supplier;

revoke all on all functions in schema private from public, anon, authenticated;
