-- InstaSupply: core schema, row level security and grants.
-- Clients get SELECT through RLS only. Every write goes through a SECURITY DEFINER
-- function or an Edge Function that uses the service role.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('customer', 'driver');

create type public.order_status as enum (
  'pending_payment', -- created, waiting for Stripe
  'paid',            -- Stripe webhook confirmed the payment
  'picked_up',       -- driver collected the order
  'delivered',       -- done
  'cancelled',       -- cancelled by customer or system (refunded if it was paid)
  'expired'          -- never paid within the payment window
);

create type public.payment_status as enum (
  'requires_payment', 'succeeded', 'canceled', 'refund_pending', 'refunded', 'failed'
);

create type public.delivery_status as enum (
  'unassigned', 'assigned', 'picked_up', 'delivered', 'cancelled'
);

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.user_role not null default 'customer',
  full_name   text not null default '' check (char_length(full_name) <= 80),
  phone       text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  is_online   boolean not null default true, -- only meaningful for drivers
  created_at  timestamptz not null default now()
);

-- Role comes ONLY from app_metadata, which only the service role can write.
-- Anything a user sends in user_metadata (sign-up form) can never make them a driver.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role := 'customer';
  v_phone text := nullif(new.raw_user_meta_data ->> 'phone', '');
begin
  if new.raw_app_meta_data ->> 'role' = 'driver' then
    v_role := 'driver';
  end if;
  if new.phone is not null and new.phone <> '' then
    v_phone := '+' || ltrim(new.phone, '+');
  end if;
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    v_phone := null;
  end if;

  insert into public.profiles (id, role, full_name, phone)
  values (
    new.id,
    v_role,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 80),
    v_phone
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Second factor: sessions that passed the phone OTP step
-- ---------------------------------------------------------------------------
create table public.verified_sessions (
  session_id  uuid primary key references auth.sessions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  verified_at timestamptz not null default now()
);

create table public.otp_attempts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('send', 'verify_fail')),
  created_at timestamptz not null default now()
);
create index otp_attempts_user_time on public.otp_attempts (user_id, created_at desc);

-- True when the caller's current session finished email+password AND phone OTP.
create function public.is_verified() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.verified_sessions v
    where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and v.user_id = auth.uid()
  );
$$;

create function public.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
create table public.products (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text not null default '',
  emoji        text not null default '',
  unit         text not null default '',
  price_cents  integer not null check (price_cents > 0 and price_cents <= 100000),
  active       boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Orders & payments
-- ---------------------------------------------------------------------------
create table public.orders (
  id                        uuid primary key default gen_random_uuid(),
  customer_id               uuid not null references public.profiles (id) on delete restrict,
  status                    public.order_status not null default 'pending_payment',
  subtotal_cents            integer not null check (subtotal_cents > 0),
  delivery_fee_cents        integer not null check (delivery_fee_cents >= 0),
  total_cents               integer not null check (total_cents = subtotal_cents + delivery_fee_cents),
  currency                  text not null default 'cad' check (currency = 'cad'),
  delivery_address          text not null check (char_length(delivery_address) between 3 and 200),
  delivery_lat              double precision check (delivery_lat between -90 and 90),
  delivery_lng              double precision check (delivery_lng between -180 and 180),
  stripe_payment_intent_id  text unique,
  cancel_reason             text,
  paid_at                   timestamptz,
  cancelled_at              timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create index orders_customer on public.orders (customer_id, created_at desc);
create index orders_pending on public.orders (created_at) where status = 'pending_payment';

create table public.order_items (
  id                uuid primary key default gen_random_uuid(),
  order_id          uuid not null references public.orders (id) on delete cascade,
  product_id        uuid not null references public.products (id),
  product_name      text not null,
  emoji             text not null default '',
  qty               integer not null check (qty between 1 and 20),
  unit_price_cents  integer not null check (unit_price_cents > 0),
  line_total_cents  integer not null check (line_total_cents = qty * unit_price_cents)
);
create index order_items_order on public.order_items (order_id);

create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null unique references public.orders (id) on delete cascade,
  payment_intent_id  text not null unique,
  amount_cents       integer not null check (amount_cents > 0),
  currency           text not null default 'cad',
  status             public.payment_status not null default 'requires_payment',
  refund_id          text,
  last_error         text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Every Stripe event id is processed at most once.
create table public.stripe_events (
  event_id      text primary key,
  type          text not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  result        text
);

-- ---------------------------------------------------------------------------
-- Deliveries & live location
-- ---------------------------------------------------------------------------
create table public.deliveries (
  id                uuid primary key default gen_random_uuid(),
  order_id          uuid not null unique references public.orders (id) on delete cascade,
  customer_id       uuid not null references public.profiles (id),
  driver_id         uuid references public.profiles (id),
  status            public.delivery_status not null default 'unassigned',
  -- denormalised so drivers and customers never need to read each other's profile
  customer_name     text not null default '',
  driver_name       text,
  dropoff_address   text not null,
  dropoff_lat       double precision,
  dropoff_lng       double precision,
  items_summary     text not null default '',
  item_count        integer not null default 0,
  assigned_at       timestamptz,
  picked_up_at      timestamptz,
  delivered_at      timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index deliveries_driver on public.deliveries (driver_id, status);
create index deliveries_unassigned on public.deliveries (created_at) where status = 'unassigned';

create table public.driver_locations (
  delivery_id  uuid primary key references public.deliveries (id) on delete cascade,
  driver_id    uuid not null references public.profiles (id),
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  heading      double precision,
  speed        double precision,
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Push tokens & audit
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  token       text primary key check (char_length(token) < 300),
  user_id     uuid not null references auth.users (id) on delete cascade,
  platform    text not null check (platform in ('ios', 'android')),
  updated_at  timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  entity      text not null,
  entity_id   uuid,
  action      text not null,
  actor       uuid,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger orders_touch before update on public.orders
  for each row execute function private.touch_updated_at();
create trigger payments_touch before update on public.payments
  for each row execute function private.touch_updated_at();
create trigger deliveries_touch before update on public.deliveries
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Grants: clients may only SELECT. Writes happen in definer functions.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant select on public.profiles, public.products, public.orders, public.order_items,
  public.payments, public.deliveries, public.driver_locations
  to authenticated;

revoke execute on function public.is_verified() from public, anon;
revoke execute on function public.my_role() from public, anon;
grant execute on function public.is_verified() to authenticated;
grant execute on function public.my_role() to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.verified_sessions enable row level security;
alter table public.otp_attempts      enable row level security;
alter table public.products          enable row level security;
alter table public.orders            enable row level security;
alter table public.order_items       enable row level security;
alter table public.payments          enable row level security;
alter table public.stripe_events     enable row level security;
alter table public.deliveries        enable row level security;
alter table public.driver_locations  enable row level security;
alter table public.push_tokens       enable row level security;
alter table public.audit_log         enable row level security;

-- profiles: own row only. Readable before OTP so the app can route and show the phone hint.
create policy "profiles: read own"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

-- products: verified users
create policy "products: verified users read active"
  on public.products for select to authenticated
  using (active and (select public.is_verified()));

-- orders: the customer who owns it; the driver assigned to it
create policy "orders: customer reads own"
  on public.orders for select to authenticated
  using (customer_id = (select auth.uid()) and (select public.is_verified()));

create policy "orders: driver reads assigned"
  on public.orders for select to authenticated
  using (
    (select public.is_verified())
    and exists (
      select 1 from public.deliveries d
      where d.order_id = orders.id and d.driver_id = (select auth.uid())
    )
  );

create policy "order_items: visible with order"
  on public.order_items for select to authenticated
  using (
    (select public.is_verified())
    and exists (
      select 1 from public.orders o
      left join public.deliveries d on d.order_id = o.id
      where o.id = order_items.order_id
        and (o.customer_id = (select auth.uid()) or d.driver_id = (select auth.uid()))
    )
  );

create policy "payments: customer reads own"
  on public.payments for select to authenticated
  using (
    (select public.is_verified())
    and exists (
      select 1 from public.orders o
      where o.id = payments.order_id and o.customer_id = (select auth.uid())
    )
  );

create policy "deliveries: driver or customer"
  on public.deliveries for select to authenticated
  using (
    (select public.is_verified())
    and (driver_id = (select auth.uid()) or customer_id = (select auth.uid()))
  );

-- live location: the driver; the customer only while the parcel is on the way
create policy "driver_locations: driver reads own"
  on public.driver_locations for select to authenticated
  using (driver_id = (select auth.uid()) and (select public.is_verified()));

create policy "driver_locations: customer reads while on the way"
  on public.driver_locations for select to authenticated
  using (
    (select public.is_verified())
    and exists (
      select 1 from public.deliveries d
      where d.id = driver_locations.delivery_id
        and d.customer_id = (select auth.uid())
        and d.status = 'picked_up'
    )
  );

-- verified_sessions, otp_attempts, stripe_events, push_tokens, audit_log:
-- RLS on with no policies = no client access at all.

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.orders, public.deliveries, public.driver_locations;
