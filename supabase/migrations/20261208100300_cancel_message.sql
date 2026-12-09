-- Cancelling after pickup was refused with the generic 'not_cancellable'.
-- Return 'already_picked_up' so the customer sees why.
create or replace function public.svc_begin_cancel(p_order uuid, p_customer uuid)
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

  if v_order.status in ('picked_up', 'delivered') then
    raise exception 'already_picked_up' using errcode = 'P0001';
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

  return jsonb_build_object('action', 'none'); -- cancelled / expired already
end $$;

revoke all on function public.svc_begin_cancel(uuid, uuid) from public, anon, authenticated;
grant execute on function public.svc_begin_cancel(uuid, uuid) to service_role;
