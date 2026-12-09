-- InstaSupply: order, payment, assignment and delivery state machine.
-- private.* functions are called only by Edge Functions (service role).
-- public.* RPCs are callable by signed-in, OTP-verified users and check ownership themselves.

create function private.audit(p_entity text, p_id uuid, p_action text, p_actor uuid, p_detail jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (entity, entity_id, action, actor, detail)
  values (p_entity, p_id, p_action, p_actor, coalesce(p_detail, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Assignment: free online driver with the fewest active deliveries.
-- Serialised with an advisory lock so two payments can't race for the same slot.
-- ---------------------------------------------------------------------------
create function private.assign_delivery(p_delivery uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_driver uuid;
  v_name text;
begin
  perform pg_advisory_xact_lock(hashtext('instasupply.assign'));

  select p.id, p.full_name into v_driver, v_name
  from public.profiles p
  where p.role = 'driver' and p.is_online
  order by (
    select count(*) from public.deliveries d
    where d.driver_id = p.id and d.status in ('assigned', 'picked_up')
  ) asc,
  (select max(d.assigned_at) from public.deliveries d where d.driver_id = p.id) asc nulls first,
  p.created_at asc
  limit 1;

  if v_driver is null then
    return null; -- stays 'unassigned' until a driver comes online
  end if;

  update public.deliveries
     set driver_id = v_driver, driver_name = v_name, status = 'assigned', assigned_at = now()
   where id = p_delivery and status = 'unassigned';

  perform private.audit('delivery', p_delivery, 'assigned', null, jsonb_build_object('driver_id', v_driver));
  return v_driver;
end $$;

-- ---------------------------------------------------------------------------
-- Order creation (prices already computed server side by the create-order function
-- from public.products; this function re-checks them against the catalogue).
-- p_items: [{ "product_id": uuid, "qty": int }]
-- ---------------------------------------------------------------------------
create function public.svc_create_order(
  p_customer uuid,
  p_items jsonb,
  p_delivery_fee_cents integer,
  p_address text,
  p_lat double precision,
  p_lng double precision
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_subtotal integer;
  v_count integer;
  v_open integer;
  v_lines jsonb;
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

  -- merge duplicate lines, then price from the catalogue
  select jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', qty))
    into v_lines
    from (
      select (i ->> 'product_id')::uuid as product_id, sum((i ->> 'qty')::int)::int as qty
        from jsonb_array_elements(p_items) i
       group by 1
    ) merged;

  if exists (select 1 from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int) where qty < 1 or qty > 20) then
    raise exception 'invalid_quantity' using errcode = 'P0001';
  end if;

  select count(*), coalesce(sum(l.qty * p.price_cents), 0)
    into v_count, v_subtotal
    from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int)
    join public.products p on p.id = l.product_id and p.active;

  if v_count <> jsonb_array_length(v_lines) then
    raise exception 'unknown_product' using errcode = 'P0001';
  end if;

  insert into public.orders (customer_id, subtotal_cents, delivery_fee_cents, total_cents,
                             delivery_address, delivery_lat, delivery_lng)
  values (p_customer, v_subtotal, p_delivery_fee_cents, v_subtotal + p_delivery_fee_cents,
          p_address, p_lat, p_lng)
  returning * into v_order;

  insert into public.order_items (order_id, product_id, product_name, emoji, qty, unit_price_cents, line_total_cents)
  select v_order.id, p.id, p.name, p.emoji, l.qty, p.price_cents, l.qty * p.price_cents
    from jsonb_to_recordset(v_lines) as l(product_id uuid, qty int)
    join public.products p on p.id = l.product_id;

  perform private.audit('order', v_order.id, 'created', p_customer, jsonb_build_object('total_cents', v_order.total_cents));
  return v_order;
end $$;

create function public.svc_attach_payment_intent(p_order uuid, p_pi text, p_amount integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.orders set stripe_payment_intent_id = p_pi
   where id = p_order and status = 'pending_payment'
     and (stripe_payment_intent_id is null or stripe_payment_intent_id = p_pi);
  if not found then
    raise exception 'order_not_payable' using errcode = 'P0001';
  end if;

  insert into public.payments (order_id, payment_intent_id, amount_cents)
  values (p_order, p_pi, p_amount)
  on conflict (order_id) do nothing;
end $$;

-- ---------------------------------------------------------------------------
-- Stripe said payment_intent.succeeded.
-- Returns: { result: paid | already_paid | refund_required | not_found, ... }
-- ---------------------------------------------------------------------------
create function public.svc_apply_payment_succeeded(p_pi text, p_amount integer, p_currency text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_delivery uuid;
  v_driver uuid;
  v_name text;
  v_summary text;
  v_count int;
begin
  select * into v_order from public.orders where stripe_payment_intent_id = p_pi for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  if v_order.status in ('paid', 'picked_up', 'delivered') then
    return jsonb_build_object('result', 'already_paid', 'order_id', v_order.id);
  end if;

  -- money arrived for an order we no longer want (cancelled/expired) or the amount is wrong
  if v_order.status in ('cancelled', 'expired')
     or p_amount <> v_order.total_cents or lower(p_currency) <> v_order.currency then
    if v_order.status = 'pending_payment' then
      update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'amount_mismatch'
       where id = v_order.id;
    end if;
    update public.payments set status = 'refund_pending' where order_id = v_order.id;
    perform private.audit('order', v_order.id, 'refund_required', null,
      jsonb_build_object('status', v_order.status, 'amount', p_amount, 'expected', v_order.total_cents));
    return jsonb_build_object('result', 'refund_required', 'order_id', v_order.id);
  end if;

  update public.orders set status = 'paid', paid_at = now() where id = v_order.id;
  update public.payments set status = 'succeeded', last_error = null where order_id = v_order.id;

  select full_name into v_name from public.profiles where id = v_order.customer_id;
  select string_agg(qty || '× ' || product_name, ', ' order by product_name), sum(qty)
    into v_summary, v_count
    from public.order_items where order_id = v_order.id;

  insert into public.deliveries (order_id, customer_id, customer_name, dropoff_address, dropoff_lat, dropoff_lng,
                                 items_summary, item_count)
  values (v_order.id, v_order.customer_id, coalesce(v_name, ''), v_order.delivery_address,
          v_order.delivery_lat, v_order.delivery_lng, coalesce(v_summary, ''), coalesce(v_count, 0))
  returning id into v_delivery;

  v_driver := private.assign_delivery(v_delivery);

  perform private.audit('order', v_order.id, 'paid', null, jsonb_build_object('pi', p_pi));
  return jsonb_build_object('result', 'paid', 'order_id', v_order.id, 'delivery_id', v_delivery, 'driver_id', v_driver);
end $$;

create function public.svc_apply_payment_failed(p_pi text, p_error text)
returns void language sql security definer set search_path = '' as $$
  update public.payments set status = 'failed', last_error = left(p_error, 300)
   where payment_intent_id = p_pi and status = 'requires_payment';
$$;

-- ---------------------------------------------------------------------------
-- Customer cancel. Locks the order so it can't interleave with the webhook.
-- Returns { action: cancel_intent | refund | none, payment_intent_id }
-- ---------------------------------------------------------------------------
create function public.svc_begin_cancel(p_order uuid, p_customer uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_delivery public.deliveries;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.customer_id <> p_customer then
    raise exception 'order_not_found' using errcode = 'P0001';
  end if;

  if v_order.status = 'pending_payment' then
    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer'
     where id = p_order;
    update public.payments set status = 'canceled' where order_id = p_order and status in ('requires_payment', 'failed');
    perform private.audit('order', p_order, 'cancelled', p_customer, '{"stage":"before_payment"}');
    return jsonb_build_object('action', 'cancel_intent', 'payment_intent_id', v_order.stripe_payment_intent_id);
  end if;

  if v_order.status = 'paid' then
    select * into v_delivery from public.deliveries where order_id = p_order for update;
    if found and v_delivery.status not in ('unassigned', 'assigned') then
      raise exception 'already_picked_up' using errcode = 'P0001';
    end if;
    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer'
     where id = p_order;
    update public.deliveries set status = 'cancelled', cancelled_at = now() where order_id = p_order;
    update public.payments set status = 'refund_pending' where order_id = p_order;
    perform private.audit('order', p_order, 'cancelled', p_customer, '{"stage":"after_payment"}');
    return jsonb_build_object('action', 'refund', 'payment_intent_id', v_order.stripe_payment_intent_id,
                              'delivery_id', v_delivery.id, 'driver_id', v_delivery.driver_id);
  end if;

  if v_order.status in ('cancelled', 'expired') then
    return jsonb_build_object('action', 'none');
  end if;

  raise exception 'not_cancellable' using errcode = 'P0001';
end $$;

create function public.svc_mark_refund(p_order uuid, p_refund_id text, p_status public.payment_status, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.payments
     set status = p_status,
         refund_id = coalesce(p_refund_id, refund_id),
         last_error = p_error
   where order_id = p_order
     and status <> 'refunded';
  perform private.audit('payment', p_order, 'refund_' || p_status::text, null,
    jsonb_build_object('refund_id', p_refund_id, 'error', p_error));
end $$;

-- Stripe's charge.refunded webhook confirms the refund
create function public.svc_apply_refunded(p_pi text, p_refund_id text)
returns void language sql security definer set search_path = '' as $$
  update public.payments set status = 'refunded', refund_id = coalesce(p_refund_id, refund_id)
   where payment_intent_id = p_pi;
$$;

-- Unpaid orders expire after 30 minutes (pg_cron).
create function private.expire_stale_orders() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update public.orders set status = 'expired', cancelled_at = now(), cancel_reason = 'payment_timeout'
   where status = 'pending_payment' and created_at < now() - interval '30 minutes';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Driver RPCs
-- ---------------------------------------------------------------------------
create function public.driver_advance_delivery(p_delivery uuid, p_status public.delivery_status)
returns public.deliveries
language plpgsql security definer set search_path = '' as $$
declare
  v_d public.deliveries;
begin
  if not public.is_verified() or public.my_role() is distinct from 'driver' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_d from public.deliveries where id = p_delivery for update;
  if not found or v_d.driver_id is distinct from auth.uid() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not ((v_d.status = 'assigned' and p_status = 'picked_up')
       or (v_d.status = 'picked_up' and p_status = 'delivered')) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  if p_status = 'picked_up' then
    update public.deliveries set status = 'picked_up', picked_up_at = now() where id = p_delivery returning * into v_d;
    update public.orders set status = 'picked_up' where id = v_d.order_id and status = 'paid';
  else
    update public.deliveries set status = 'delivered', delivered_at = now() where id = p_delivery returning * into v_d;
    update public.orders set status = 'delivered' where id = v_d.order_id and status = 'picked_up';
    delete from public.driver_locations where delivery_id = p_delivery;
  end if;

  perform private.audit('delivery', p_delivery, p_status::text, auth.uid());
  return v_d;
end $$;

create function public.driver_update_location(
  p_delivery uuid, p_lat double precision, p_lng double precision,
  p_heading double precision default null, p_speed double precision default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_verified() or public.my_role() is distinct from 'driver' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.deliveries
     where id = p_delivery and driver_id = auth.uid() and status = 'picked_up'
  ) then
    raise exception 'not_on_the_way' using errcode = 'P0001';
  end if;

  insert into public.driver_locations (delivery_id, driver_id, lat, lng, heading, speed, updated_at)
  values (p_delivery, auth.uid(), p_lat, p_lng, p_heading, p_speed, now())
  on conflict (delivery_id) do update
    set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading,
        speed = excluded.speed, updated_at = now();
end $$;

create function public.driver_set_online(p_online boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if not public.is_verified() or public.my_role() is distinct from 'driver' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.profiles set is_online = p_online where id = auth.uid();
  if p_online then
    for r in select id from public.deliveries where status = 'unassigned' order by created_at limit 10 loop
      perform private.assign_delivery(r.id);
    end loop;
  end if;
  return p_online;
end $$;

-- Push token registration. A token moves to whoever is signed in on that device.
create function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_verified() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_token !~ '^ExponentPushToken\[[A-Za-z0-9_-]+\]$' or p_platform not in ('ios', 'android') then
    raise exception 'invalid_token' using errcode = 'P0001';
  end if;
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;

-- svc_* live in public so the service role can reach them through the API,
-- but nobody else may execute them.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'svc\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

revoke execute on function public.driver_advance_delivery(uuid, public.delivery_status) from public, anon;
revoke execute on function public.driver_update_location(uuid, double precision, double precision, double precision, double precision) from public, anon;
revoke execute on function public.driver_set_online(boolean) from public, anon;
revoke execute on function public.register_push_token(text, text) from public, anon;
revoke execute on function public.unregister_push_token(text) from public, anon;

grant execute on function public.driver_advance_delivery(uuid, public.delivery_status) to authenticated;
grant execute on function public.driver_update_location(uuid, double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.driver_set_online(boolean) to authenticated;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;
