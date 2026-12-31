-- Requires pg_cron, pg_net, Vault and public.rbg_orders.
-- One row per order. A lost acknowledgement can cause duplicate delivery.
begin;
create table if not exists public.rbg_discord_jobs (
  order_id integer primary key references public.rbg_orders(id) on delete cascade,
  payload jsonb not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  due_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.rbg_discord_jobs enable row level security;
revoke all on public.rbg_discord_jobs from public, anon, authenticated;

create or replace function public.rbg_enqueue_discord() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((to_jsonb(new)->>'is_test')::boolean, false)
    or to_jsonb(new)->>'archived_at' is not null then return new; end if;
  insert into public.rbg_discord_jobs (order_id, payload)
  values (new.id, jsonb_build_object(
    'order_code', new.order_code, 'large_qty', new.large_qty,
    'small_qty', new.small_qty, 'xo_qty', new.xo_qty,
    'total_amount', new.total_amount, 'pickup_date', new.pickup_date,
    'time_slot', new.time_slot, 'mtr_line', new.mtr_line,
    'station', new.station, 'delivery_fee', new.delivery_fee
  ));
  return new;
end;
$$;
revoke all on function public.rbg_enqueue_discord() from public, anon, authenticated;
create or replace trigger rbg_order_notification after insert on public.rbg_orders
for each row execute function public.rbg_enqueue_discord();

create or replace function public.rbg_claim_discord(requested_id integer)
returns setof public.rbg_discord_jobs
language sql security definer set search_path = '' as $$
  with pending as (
    select order_id from public.rbg_discord_jobs
    where sent_at is null and attempts < 5 and due_at <= now()
      and (requested_id is null or order_id = requested_id)
    order by due_at, order_id limit 2 for update skip locked
  )
  update public.rbg_discord_jobs j
  set attempts = j.attempts + 1, due_at = now() + interval '2 minutes'
  from pending where j.order_id = pending.order_id
  returning j.*;
$$;

create or replace function public.rbg_finish_discord(
  job_id integer, attempt integer, delivered boolean, delay_seconds integer
) returns boolean language sql security definer set search_path = '' as $$
  update public.rbg_discord_jobs
  set sent_at = case when delivered then now() end,
      due_at = now() + make_interval(secs => greatest(60, delay_seconds))
  where order_id = job_id and attempts = attempt and sent_at is null
  returning true;
$$;
revoke all on function public.rbg_claim_discord(integer),
  public.rbg_finish_discord(integer, integer, boolean, integer) from public, anon, authenticated;
grant execute on function public.rbg_claim_discord(integer),
  public.rbg_finish_discord(integer, integer, boolean, integer) to service_role;

-- Store the full endpoint URL and the matching bearer secret in Vault.
-- Keep the cron command itself free of secrets. No calls while idle.
select cron.schedule('rbg-discord-retry', '* * * * *', $cron$
  select net.http_post(
    url := endpoint.decrypted_secret,
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
  from vault.decrypted_secrets endpoint cross join vault.decrypted_secrets bearer
  where endpoint.name = 'rbg_discord_endpoint' and bearer.name = 'rbg_discord_cron_secret'
    and exists (select 1 from public.rbg_discord_jobs
                where sent_at is null and attempts < 5 and due_at <= now());
$cron$);
commit;
