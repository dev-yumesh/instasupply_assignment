-- The construction catalogue raised the per-line limit to 99 (svc_create_order and the
-- create-order function both accept 1–99: a framing job needs more than 20 studs), but the
-- original order_items check still capped qty at 20. An order for 21–99 of one item passed
-- validation and then failed on insert with a server error. Align the table with the rule.

alter table public.order_items
  drop constraint order_items_qty_check,
  add constraint order_items_qty_check check (qty between 1 and 99);
