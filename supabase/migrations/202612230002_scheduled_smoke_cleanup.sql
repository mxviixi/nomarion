-- Operator-only maintenance. Neither function elevates the caller's privileges.
create schema nomarion_ops;
revoke all on schema nomarion_ops from public, anon, authenticated, service_role;

-- Shared by immediate teardown and stale recovery. Return the entire locked
-- group or no rows. A matching email or display name alone never grants access.
create function nomarion_ops.lock_smoke_run(p_run text)
returns table(actors uuid[], homes uuid[], last_activity timestamptz)
language plpgsql security invoker set search_path = '' as $$
declare
  admin_email text := 'nomarion-smoke-' || p_run || '-admin@example.test';
  member_email text := 'nomarion-smoke-' || p_run || '-member@example.test';
  expected integer;
  matched integer;
begin
  if p_run is null or p_run !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then return; end if;

  -- Include both sides of any marker/address mismatch, then reject the group.
  select array_agg(t.id order by t.id) into actors from (
    select u.id from auth.users u
    where u.raw_app_meta_data->>'nomarion_smoke_run'=p_run
       or u.email in (admin_email,member_email)
    order by u.id for update
  ) t;
  expected := cardinality(actors);
  if expected is null or expected not in (1,2) then return; end if;

  perform 1 from auth.sessions where user_id=any(actors) for update;
  perform 1 from public.profiles where id=any(actors) for update;
  select array_agg(t.id order by t.id) into homes from (
    select h.id from public.households h where h.created_by=any(actors)
    order by h.id for update
  ) t;
  if cardinality(homes) is distinct from expected then return; end if;
  perform 1 from public.household_members
    where household_id=any(homes) or user_id=any(actors) for update;

  select count(distinct u.id), max(greatest(u.created_at,u.updated_at,u.last_sign_in_at,
    (select max(greatest(s.created_at,s.updated_at)) from auth.sessions s where s.user_id=u.id)))
  into matched,last_activity
  from auth.users u
    join public.profiles p on p.id=u.id
    join public.households h on h.created_by=u.id
    join public.household_members m on m.household_id=h.id and m.user_id=u.id and m.is_admin
  where u.id=any(actors) and h.id=any(homes) and u.created_at is not null
    and u.raw_app_meta_data->>'nomarion_smoke_run'=p_run
    and ((u.email=admin_email and p.display_name='Smoke Admin')
      or (u.email=member_email and p.display_name='Smoke Member'))
    and h.name=p.display_name || '''s household';

  if matched <> expected
    or exists(select 1 from public.household_members where (household_id=any(homes)) <> (user_id=any(actors)))
    or exists(select 1 from public.household_invites where household_id=any(homes) or created_by=any(actors))
    or exists(select 1 from public.recurring_transactions where household_id=any(homes) or user_id=any(actors))
    or exists(select 1 from public.financial_profiles where household_id=any(homes) or user_id=any(actors))
    or exists(select 1 from public.household_notes where household_id=any(homes))
    or exists(select 1 from public.home_settings where household_id=any(homes))
    or exists(select 1 from public.home_items where household_id=any(homes))
    or exists(select 1 from public.home_plans where household_id=any(homes))
    or exists(select 1 from public.health_profiles where owner_id=any(actors))
    or exists(select 1 from public.health_access_grants where household_id=any(homes) or grantee_id=any(actors))
    or exists(select 1 from public.fitness_entries where owner_id=any(actors))
    or exists(select 1 from public.travel_trips where owner_id=any(actors))
    or exists(select 1 from public.ai_conversations where user_id=any(actors) or household_id=any(homes))
    or exists(select 1 from public.life_request_receipts where household_id=any(homes))
    or exists(select 1 from public.life_inbox_items where household_id=any(homes))
    or exists(select 1 from public.life_routines where household_id=any(homes))
    or exists(select 1 from public.life_reminders where household_id=any(homes))
    or exists(select 1 from public.life_item_preferences where household_id=any(homes))
    or exists(select 1 from public.life_daily_capacity where household_id=any(homes))
  then return; end if;
  return next;
end $$;

create function nomarion_ops.recover_smoke_runs()
returns table(removed integer, skipped integer)
language plpgsql security invoker set search_path = '' set lock_timeout = '2s' as $$
declare
  candidate text;
  target record;
  cutoff constant timestamptz := now() - interval '1 hour';
begin
  removed := 0;
  skipped := 0;
  -- Serialize smoke startup and the timer. Recheck activity after taking locks.
  if not pg_try_advisory_xact_lock(20261223, 2) then return next; return; end if;
  for candidate in
    select u.raw_app_meta_data->>'nomarion_smoke_run' from auth.users u
    where u.raw_app_meta_data->>'nomarion_smoke_run' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    group by 1
    having bool_and(u.created_at is not null and greatest(u.created_at,u.updated_at,u.last_sign_in_at,
      (select max(greatest(s.created_at,s.updated_at)) from auth.sessions s where s.user_id=u.id)) < cutoff)
  loop
    select * into target from nomarion_ops.lock_smoke_run(candidate);
    if not found or target.last_activity is null or target.last_activity >= cutoff then
      skipped := skipped + 1;
      continue;
    end if;
    delete from public.households where id=any(target.homes);
    delete from auth.users where id=any(target.actors);
    if exists(select 1 from auth.users where id=any(target.actors))
      or exists(select 1 from auth.sessions where user_id=any(target.actors))
      or exists(select 1 from public.profiles where id=any(target.actors))
      or exists(select 1 from public.households where id=any(target.homes))
      or exists(select 1 from public.household_members where household_id=any(target.homes) or user_id=any(target.actors))
    then raise exception 'Incomplete QA cleanup'; end if;
    removed := removed + 1;
  end loop;
  return next;
end $$;

revoke all on function nomarion_ops.lock_smoke_run(text),
  nomarion_ops.recover_smoke_runs() from public, anon, authenticated, service_role;

-- The isolated harness provides a recording cron.schedule stand-in. On a
-- hosted database missing Cron, registration must fail the migration.
do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
  end if;
end $$;
select cron.schedule('nomarion-smoke-cleanup', '8,23,38,53 * * * *',
  'select * from nomarion_ops.recover_smoke_runs()');
