-- Personal fitness, scoped to an active household membership.
create table public.fitness_entries (
  id uuid primary key,
  household_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('plan','workout','goal')),
  title text not null check (length(btrim(title)) between 1 and 120),
  date date not null check (date between '1900-01-01' and '2200-12-31'),
  minutes integer not null check (minutes between 1 and 1440),
  details text not null default '' check (length(details) <= 5000),
  target numeric not null check (target > 0 and target <= 1000000000),
  current numeric not null check (current >= 0 and current <= 1000000000),
  unit text not null check (length(btrim(unit)) between 1 and 40),
  source_plan uuid references public.fitness_entries(id) on delete set null,
  version integer not null default 1 check (version > 0),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  check (source_plan is null or kind = 'workout')
);
create index fitness_owner_date on public.fitness_entries(household_id,owner_id,date);
alter table public.fitness_entries enable row level security;
create policy "fitness owner read" on public.fitness_entries for select to authenticated
  using (owner_id = auth.uid() and public.is_household_member(household_id));
revoke all on public.fitness_entries from public,anon,authenticated;
grant select on public.fitness_entries to authenticated;

create function public.save_fitness_entry(p_household uuid,p_id uuid,p_version integer,p_value jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing public.fitness_entries; proposed public.fitness_entries;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for key share;
  if not found then raise exception 'Active household membership required' using errcode='42501'; end if;
  if p_id is null or p_version is null or p_version < 0 or p_value is null then raise exception 'Invalid fitness input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into existing from public.fitness_entries where id=p_id for update;
  if found and (existing.owner_id <> auth.uid() or existing.household_id <> p_household) then
    raise exception 'Fitness record unavailable' using errcode='42501';
  end if;
  proposed.id := p_id;
  proposed.household_id := p_household;
  proposed.owner_id := auth.uid();
  proposed.kind := p_value->>'kind';
  proposed.title := btrim(p_value->>'title');
  proposed.date := (p_value->>'date')::date;
  proposed.minutes := (p_value->>'minutes')::integer;
  proposed.details := p_value->>'details';
  proposed.target := (p_value->>'target')::numeric;
  proposed.current := (p_value->>'current')::numeric;
  proposed.unit := btrim(p_value->>'unit');
  proposed.source_plan := (p_value->>'source_plan')::uuid;
  proposed.version := p_version + 1;
  if proposed.source_plan is not null and not exists (
    select 1 from public.fitness_entries where id=proposed.source_plan and kind='plan'
      and owner_id=auth.uid() and household_id=p_household
  ) then raise exception 'Plan unavailable' using errcode='42501'; end if;
  if existing.id is not null then
    if existing.kind <> proposed.kind then raise exception 'Record type cannot change'; end if;
    -- Exact retry after a lost response returns the same row, without duplicate logs.
    if to_jsonb(existing) = to_jsonb(proposed) then return to_jsonb(existing); end if;
    if existing.version <> p_version then raise exception 'Fitness edit conflict'; end if;
    update public.fitness_entries set title=proposed.title,date=proposed.date,minutes=proposed.minutes,
      details=proposed.details,target=proposed.target,current=proposed.current,unit=proposed.unit,
      source_plan=proposed.source_plan,version=proposed.version where id=p_id returning * into proposed;
  else
    if p_version <> 0 then raise exception 'Fitness edit conflict'; end if;
    insert into public.fitness_entries select proposed.* returning * into proposed;
  end if;
  return to_jsonb(proposed);
end $$;
create function public.delete_fitness_entry(p_household uuid,p_id uuid,p_version integer)
returns void language plpgsql security definer set search_path='' as $$
declare existing public.fitness_entries;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for key share;
  if not found then raise exception 'Active household membership required' using errcode='42501'; end if;
  select * into existing from public.fitness_entries where id=p_id for update;
  if not found then return; end if;
  if existing.owner_id <> auth.uid() or existing.household_id <> p_household then
    raise exception 'Fitness record unavailable' using errcode='42501';
  end if;
  if p_version is null or existing.version <> p_version then raise exception 'Fitness edit conflict'; end if;
  delete from public.fitness_entries where id=p_id;
end $$;
revoke all on function public.save_fitness_entry(uuid,uuid,integer,jsonb),public.delete_fitness_entry(uuid,uuid,integer) from public,anon;
grant execute on function public.save_fitness_entry(uuid,uuid,integer,jsonb),public.delete_fitness_entry(uuid,uuid,integer) to authenticated;

alter table public.household_role_apps drop constraint household_role_apps_app_id_check;
alter table public.household_role_apps add constraint household_role_apps_app_id_check
  check (app_id in ('home','finance','health','fitness','travel','design'));
-- Include Fitness for existing and future default household roles.
insert into public.household_role_apps(role_id,app_id)
  select id,'fitness' from public.household_roles where is_default on conflict do nothing;
create function public.add_default_fitness_app() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.is_default then insert into public.household_role_apps(role_id,app_id) values(new.id,'fitness') on conflict do nothing; end if;
  return new;
end $$;
revoke all on function public.add_default_fitness_app() from public,anon,authenticated;
create trigger default_fitness_app after insert on public.household_roles for each row execute function public.add_default_fitness_app();

create or replace function public.create_household_role(p_household_id uuid,p_name text,p_app_ids text[]) returns uuid language plpgsql security definer set search_path='' as $$ declare r uuid; begin
  perform public.lock_admin(p_household_id);
  if exists(select 1 from unnest(coalesce(p_app_ids,array[]::text[])) x where x not in ('home','finance','health','fitness','travel','design')) then raise exception 'Unknown app'; end if;
  insert into public.household_roles(household_id,name) values(p_household_id,btrim(p_name)) returning id into r;
  insert into public.household_role_apps select r,x from (select distinct unnest(coalesce(p_app_ids,array[]::text[])) x) s;
  return r;
end $$;

create or replace function public.update_household_role(p_role_id uuid,p_name text,p_app_ids text[]) returns void language plpgsql security definer set search_path='' as $$ declare h uuid; begin
  select household_id into h from public.household_roles where id=p_role_id; if h is null then raise exception 'Role not found'; end if; perform public.lock_admin(h);
  if exists(select 1 from unnest(coalesce(p_app_ids,array[]::text[])) x where x not in ('home','finance','health','fitness','travel','design')) then raise exception 'Unknown app'; end if;
  update public.household_roles set name=btrim(p_name) where id=p_role_id; delete from public.household_role_apps where role_id=p_role_id; insert into public.household_role_apps select p_role_id,x from (select distinct unnest(coalesce(p_app_ids,array[]::text[])) x) s;
end $$;
