-- Apply after schema.sql and notifications.sql, before enabling test checkout.
begin;
alter table public.rbg_orders
  add column if not exists is_test boolean not null default false,
  add column if not exists archived_at timestamptz;
create or replace trigger rbg_order_notification after insert on public.rbg_orders
  for each row when (not new.is_test and new.archived_at is null)
  execute function public.rbg_enqueue_discord();

create or replace function public.rbg_lookup(p_code text, p_phone text)
returns setof public.rbg_orders language sql stable set search_path = '' as $$
  select * from public.rbg_orders where order_code = p_code and phone = p_phone
    and not is_test and archived_at is null;
$$;
create or replace function public.rbg_bulk_status(p_ids integer[], p_status text)
returns integer language plpgsql set search_path = '' as $$
declare affected integer;
begin
  update public.rbg_orders set status = p_status where id = any(p_ids)
    and not is_test and archived_at is null;
  get diagnostics affected = row_count;
  return affected;
end;
$$;
notify pgrst, 'reload schema';
commit;
