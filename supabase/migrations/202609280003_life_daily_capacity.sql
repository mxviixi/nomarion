-- Owner-scoped daily planning limits. These preferences coordinate Today only;
-- they do not grant access to any source record.

create table public.life_daily_capacity (
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  max_items integer check (max_items between 1 and 100),
  max_minutes integer check (max_minutes between 1 and 1440),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  primary key(household_id,owner_id)
);

alter table public.life_daily_capacity enable row level security;
revoke all on public.life_daily_capacity from public,anon,authenticated;
grant select on public.life_daily_capacity to authenticated;
create policy life_capacity_read on public.life_daily_capacity for select to authenticated using(
  owner_id=auth.uid() and public.is_household_member(household_id)
);

create function public.save_life_daily_capacity(
  p_household uuid,p_request uuid,p_expected integer,p_max_items integer,p_max_minutes integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_request jsonb:=jsonb_build_object('expected',p_expected,'max_items',p_max_items,'max_minutes',p_max_minutes);
  v_prior public.life_request_receipts;
  v_capacity public.life_daily_capacity;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='42501'; end if;
  perform 1 from public.households where id=p_household for update;
  perform 1 from public.household_members where household_id=p_household and user_id=v_actor for key share;
  if not found then raise exception 'ACTIVE_MEMBERSHIP_REQUIRED' using errcode='42501'; end if;
  if p_request is null or p_expected is null or p_expected<0
    or p_max_items is not null and p_max_items not between 1 and 100
    or p_max_minutes is not null and p_max_minutes not between 1 and 1440
  then raise exception 'INVALID_CAPACITY'; end if;
  select * into v_prior from public.life_request_receipts where owner_id=v_actor and request_id=p_request;
  if found then
    if v_prior.household_id<>p_household or v_prior.operation<>'capacity_save' or v_prior.request<>v_request then raise exception 'REQUEST_REUSED'; end if;
    return v_prior.result;
  end if;
  select * into v_capacity from public.life_daily_capacity where household_id=p_household and owner_id=v_actor for update;
  if found then
    if v_capacity.version<>p_expected then raise exception 'CONFLICT'; end if;
    update public.life_daily_capacity set max_items=p_max_items,max_minutes=p_max_minutes,version=version+1,updated_at=now()
      where household_id=p_household and owner_id=v_actor returning * into v_capacity;
  else
    if p_expected<>0 then raise exception 'CONFLICT'; end if;
    insert into public.life_daily_capacity(household_id,owner_id,max_items,max_minutes)
      values(p_household,v_actor,p_max_items,p_max_minutes) returning * into v_capacity;
  end if;
  v_result:=to_jsonb(v_capacity);
  insert into public.life_request_receipts(household_id,owner_id,request_id,operation,request,result)
    values(p_household,v_actor,p_request,'capacity_save',v_request,v_result);
  return v_result;
end $$;

revoke all on function public.save_life_daily_capacity(uuid,uuid,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.save_life_daily_capacity(uuid,uuid,integer,integer,integer) to authenticated;
