-- Private trips, with explicit household read sharing. Only the owner edits.
create table public.travel_trips (
  id uuid primary key,
  household_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check (version > 0),
  title text not null check (length(btrim(title)) between 1 and 120),
  start_date date,
  end_date date,
  timezone text not null,
  shared boolean not null default false,
  participant_ids uuid[] not null,
  itinerary jsonb not null default '[]',
  packing jsonb not null default '[]',
  archived boolean not null default false,
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  check ((start_date is null and end_date is null) or (start_date is not null and end_date is not null and end_date >= start_date and start_date >= '1900-01-01' and end_date <= '2200-12-31'))
);
create index travel_household_date on public.travel_trips(household_id,start_date);
alter table public.travel_trips enable row level security;
create policy "read owned or shared trips" on public.travel_trips for select to authenticated
  using (public.is_household_member(household_id) and (owner_id=auth.uid() or shared));
revoke all on public.travel_trips from public,anon,authenticated;
grant select on public.travel_trips to authenticated;

create function public.save_travel_trip(p_household uuid,p_id uuid,p_version integer,p_value jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing public.travel_trips; proposed public.travel_trips; item jsonb; member_id uuid;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for key share;
  if not found then raise exception 'Active household membership required' using errcode='42501'; end if;
  if p_id is null or p_version is null or p_version < 0 or p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid trip input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into existing from public.travel_trips where id=p_id for update;
  if found and (existing.owner_id <> auth.uid() or existing.household_id <> p_household) then raise exception 'Trip unavailable' using errcode='42501'; end if;
  proposed.id := p_id; proposed.household_id := p_household; proposed.owner_id := auth.uid(); proposed.version := p_version+1;
  proposed.title := btrim(p_value->>'title');
  proposed.start_date := (p_value->>'start_date')::date; proposed.end_date := (p_value->>'end_date')::date;
  proposed.timezone := p_value->>'timezone'; proposed.shared := (p_value->>'shared')::boolean;
  proposed.archived := (p_value->>'archived')::boolean;
  if not exists(select 1 from pg_timezone_names where name=proposed.timezone) then raise exception 'Invalid trip time zone'; end if;
  if jsonb_typeof(p_value->'participant_ids') is distinct from 'array' or jsonb_array_length(p_value->'participant_ids') > 100 then raise exception 'Invalid travelers'; end if;
  proposed.participant_ids := array(select distinct value::uuid from jsonb_array_elements_text(p_value->'participant_ids'));
  -- Canonical order also makes exact retries deterministic.
  proposed.participant_ids := array(select unnest(proposed.participant_ids) order by 1);
  foreach member_id in array proposed.participant_ids loop
    perform 1 from public.household_members where household_id=p_household and user_id=member_id for key share;
    if not found then raise exception 'Traveler must be a household member'; end if;
  end loop;
  proposed.itinerary := p_value->'itinerary'; proposed.packing := p_value->'packing';
  if jsonb_typeof(proposed.itinerary) is distinct from 'array' or jsonb_typeof(proposed.packing) is distinct from 'array' then raise exception 'Invalid trip items'; end if;
  if jsonb_array_length(proposed.itinerary)>300 or jsonb_array_length(proposed.packing)>200 or octet_length(p_value::text)>1200000 then raise exception 'Trip is too large'; end if;
  for item in select value from jsonb_array_elements(proposed.itinerary) loop
    if jsonb_typeof(item->'id') is distinct from 'string' or jsonb_typeof(item->'title') is distinct from 'string'
      or jsonb_typeof(item->'date') is distinct from 'string' or jsonb_typeof(item->'time') is distinct from 'string'
      or jsonb_typeof(item->'details') is distinct from 'string' or jsonb_typeof(item->'kind') is distinct from 'string'
      then raise exception 'Invalid itinerary item'; end if;
    if jsonb_typeof(item) is distinct from 'object' or item->>'id' is null or length(item->>'id') not between 1 and 100
      or item->>'title' is null or length(btrim(item->>'title')) not between 1 and 120
      or item->>'kind' is null or item->>'kind' not in ('activity','flight','stay')
      or item->>'date' is null or item->>'date' !~ '^\d{4}-\d{2}-\d{2}$'
      or (item->>'date')::date not between '1900-01-01' and '2200-12-31'
      or (proposed.start_date is not null and (item->>'date')::date not between proposed.start_date and proposed.end_date)
      or item->>'time' is null or (item->>'time' <> '' and item->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
      or item->>'details' is null or length(item->>'details')>3000
      then raise exception 'Invalid itinerary item'; end if;
  end loop;
  for item in select value from jsonb_array_elements(proposed.packing) loop
    if jsonb_typeof(item->'id') is distinct from 'string' or jsonb_typeof(item->'title') is distinct from 'string'
      then raise exception 'Invalid packing item'; end if;
    if jsonb_typeof(item) is distinct from 'object' or item->>'id' is null or length(item->>'id') not between 1 and 100
      or item->>'title' is null or length(btrim(item->>'title')) not between 1 and 120
      or jsonb_typeof(item->'checked') is distinct from 'boolean' then raise exception 'Invalid packing item'; end if;
  end loop;
  if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(proposed.itinerary))
    or (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(proposed.packing)) then raise exception 'Duplicate trip items'; end if;
  if existing.id is not null then
    if to_jsonb(existing)=to_jsonb(proposed) then return to_jsonb(existing); end if;
    if existing.version<>p_version then raise exception 'Trip edit conflict'; end if;
    update public.travel_trips set title=proposed.title,start_date=proposed.start_date,end_date=proposed.end_date,
      timezone=proposed.timezone,shared=proposed.shared,participant_ids=proposed.participant_ids,
      itinerary=proposed.itinerary,packing=proposed.packing,archived=proposed.archived,version=proposed.version
      where id=p_id returning * into proposed;
  else
    if p_version<>0 then raise exception 'Trip edit conflict'; end if;
    insert into public.travel_trips select proposed.* returning * into proposed;
  end if;
  return to_jsonb(proposed);
end $$;
revoke all on function public.save_travel_trip(uuid,uuid,integer,jsonb) from public,anon;
grant execute on function public.save_travel_trip(uuid,uuid,integer,jsonb) to authenticated;
