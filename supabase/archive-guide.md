# Test checkout rollout

1. Run `test-orders.sql` after the existing schema and outbox scripts. Confirm both columns and the notification trigger condition before deploying. No order is changed by the migration.
2. Deploy the application. Check the authenticated CMS and normal checkout reads. Test mode is an explicit 15-minute CMS session action, not personal attribution for a shared seller account. It stores placeholder contact fields, prefixes codes with TEST-, and never calls Discord.
3. For a one-time archive, preview only the IDs, count, sum and dates up to the approved cutoff. Freeze the reviewed ID set. Exclude new orders, including any placed while reviewing. Do not copy contact data. Confirm there are no outstanding jobs for the batch. If any are pending, stop and investigate before archiving.
4. Use this transaction with reviewed parameters in the project SQL editor. Keep the resulting archive timestamp and count for recovery. The empty ID array and zero count are intentionally inert.

```sql
begin;
do $$
declare
  reviewed integer[] := array[]::integer[];
  expected integer := 0;
  affected integer;
begin
  if expected = 0 or exists (
    select 1 from public.rbg_discord_jobs
    where order_id = any(reviewed) and sent_at is null
  ) then raise exception 'Empty batch or undelivered jobs'; end if;
  update public.rbg_orders set is_test = true, archived_at = now()
    where id = any(reviewed) and not is_test and archived_at is null;
  get diagnostics affected = row_count;
  if affected <> expected then raise exception 'Batch changed'; end if;
end $$;
commit;
```

Check active count, archive count and amounts again. To restore the historical batch only, within a transaction set is_test=false and archived_at=null for the same reviewed IDs AND exact archived_at timestamp, verifying affected count before commit. This does not fire the insert notification. Never restore new TEST- checkouts into fulfillment. Previously delivered messages are unaffected.

For application rollback retain the migration and active-order filters. Revert visual work independently. Before reverting to a version without filters, disable test entry and account for archived records or they would reappear in sales.
