-- InstaSupply: push notification triggers, scheduled jobs and catalogue seed.
--
-- The trigger calls the `notify` Edge Function through pg_net. The function URL and the
-- shared secret live in Supabase Vault, never in this file. Set them once per project:
--
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<random 32+ char string>', 'internal_hook_secret');
--
-- (The same secret goes into the Edge Function env as INTERNAL_HOOK_SECRET.)

create function private.notify_delivery_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_event text;
  v_url text;
  v_secret text;
begin
  if tg_op = 'INSERT' then
    if new.driver_id is not null then v_event := 'assigned'; end if;
  else
    if new.driver_id is not null and new.driver_id is distinct from old.driver_id then
      v_event := 'assigned';
    elsif new.status is distinct from old.status then
      v_event := new.status::text; -- picked_up | delivered | cancelled
    end if;
  end if;

  if v_event is null then
    return new;
  end if;

  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'internal_hook_secret';
    if v_url is null or v_secret is null then
      raise warning 'notify: vault secrets missing, push skipped';
      return new;
    end if;

    perform net.http_post(
      url     := v_url || '/functions/v1/notify',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', v_secret),
      body    := jsonb_build_object('delivery_id', new.id, 'event', v_event),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- a push failure must never roll back a payment or a status change
    raise warning 'notify: %', sqlerrm;
  end;
  return new;
end $$;

create trigger deliveries_notify
  after insert or update of driver_id, status on public.deliveries
  for each row execute function private.notify_delivery_event();

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
-- expire unpaid orders
select cron.schedule('expire-stale-orders', '*/5 * * * *', $$select private.expire_stale_orders()$$);

-- old OTP attempt rows are only needed for rate limiting
select cron.schedule('prune-otp-attempts', '17 3 * * *',
  $$delete from public.otp_attempts where created_at < now() - interval '2 days'$$);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
insert into public.products (name, description, emoji, unit, price_cents, sort_order) values
  ('Bananas',             'Ripe Cavendish bananas',           '🍌', 'Bunch of 6',  249,  1),
  ('Avocados',            'Hass avocados, ready to eat',      '🥑', 'Pack of 3',   599,  2),
  ('Whole Milk',          'Fresh 3.25% milk',                 '🥛', '2 L',         589,  3),
  ('Free-Range Eggs',     'Large brown eggs',                 '🥚', 'Dozen',       649,  4),
  ('Sourdough Bread',     'Baked fresh this morning',         '🍞', '700 g loaf',  699,  5),
  ('Cold Brew Coffee',    'Smooth, unsweetened',              '☕', '1 L',         899,  6),
  ('Strawberries',        'Sweet Ontario strawberries',       '🍓', '454 g',       549,  7),
  ('Sparkling Water',     'Lime, 12 cans',                    '🥤', '12 × 355 ml', 799,  8),
  ('Cheddar Cheese',      'Aged 2 years',                     '🧀', '400 g',      1099,  9),
  ('Dark Chocolate',      '70% cocoa',                        '🍫', '100 g',       399, 10);
