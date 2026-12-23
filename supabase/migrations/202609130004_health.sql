-- Adult, self-managed personal health records. Profiles belong to people;
-- household-scoped grants are only a revocable sharing channel.
create table public.health_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  display_name text not null check(length(btrim(display_name)) between 1 and 100),
  timezone text not null,
  adult_attested_at timestamptz not null,
  consent_version text not null check(length(consent_version) between 1 and 40),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.health_access_grants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  grantee_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null check(permission in ('view','manage')),
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  version integer not null default 1,
  unique(profile_id,household_id,grantee_id),
  check(grantee_id<>granted_by)
);
create table public.health_observations (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  kind text not null check(kind in ('weight','height','blood_pressure','heart_rate','blood_oxygen','temperature','blood_glucose','a1c','cholesterol','sleep','activity','pain','symptom','menstrual_cycle','custom')),
  value_primary numeric(14,3),
  value_secondary numeric(14,3),
  value_text text not null default '' check(length(value_text)<=1000),
  unit text not null default '' check(length(unit)<=40),
  source text not null default 'manual' check(length(source)<=200),
  reference_range text not null default '' check(length(reference_range)<=200),
  note text not null default '' check(length(note)<=5000),
  observed_at timestamptz not null,
  version integer not null default 1,
  archived_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.health_records (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  kind text not null check(kind in ('medication','allergy','condition','immunization','care_team','blood_type','insurance','emergency_contact')),
  title text not null check(length(btrim(title)) between 1 and 200),
  detail text not null default '' check(length(detail)<=2000),
  schedule text not null default '' check(length(schedule)<=500),
  status text not null default 'active' check(status in ('active','inactive','resolved')),
  occurred_on date,
  ended_on date,
  version integer not null default 1,
  archived_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(ended_on is null or occurred_on is null or ended_on>=occurred_on)
);
create table public.health_appointments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  title text not null check(length(btrim(title)) between 1 and 200),
  clinician text not null default '' check(length(clinician)<=200),
  facility text not null default '' check(length(facility)<=300),
  starts_at timestamptz not null,
  timezone text not null,
  status text not null default 'upcoming' check(status in ('upcoming','completed','cancelled','no_show')),
  reason text not null default '' check(length(reason)<=1000),
  preparation text not null default '' check(length(preparation)<=3000),
  visit_note text not null default '' check(length(visit_note)<=5000),
  version integer not null default 1,
  archived_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.health_access_audit (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  actor_id uuid not null,
  action text not null check(action in ('profile_created','viewed','grant_changed','grant_revoked','record_changed','exported')),
  target_id uuid,
  occurred_at timestamptz not null default now()
);
create table public.health_mutation_receipts (
  profile_id uuid not null references public.health_profiles(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  request jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(profile_id,actor_id,request_id)
);
create index health_grants_grantee on public.health_access_grants(grantee_id,household_id,revoked_at);
create index health_observations_list on public.health_observations(profile_id,archived_at,observed_at desc);
create index health_records_list on public.health_records(profile_id,kind,archived_at,status);
create index health_appointments_list on public.health_appointments(profile_id,archived_at,starts_at desc);
create index health_audit_list on public.health_access_audit(profile_id,occurred_at desc);

create function public.health_can_view(p_profile uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.health_profiles p where p.id=p_profile and (
      p.owner_id=auth.uid() or exists(
        select 1 from public.health_access_grants g
        join public.household_members owner_member on owner_member.household_id=g.household_id and owner_member.user_id=p.owner_id
        join public.household_members grantee_member on grantee_member.household_id=g.household_id and grantee_member.user_id=g.grantee_id
        where g.profile_id=p.id and g.grantee_id=auth.uid() and g.revoked_at is null
      )
    )
  )
$$;
create function public.health_can_manage(p_profile uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.health_profiles p where p.id=p_profile and (
      p.owner_id=auth.uid() or exists(
        select 1 from public.health_access_grants g
        join public.household_members owner_member on owner_member.household_id=g.household_id and owner_member.user_id=p.owner_id
        join public.household_members grantee_member on grantee_member.household_id=g.household_id and grantee_member.user_id=g.grantee_id
        where g.profile_id=p.id and g.grantee_id=auth.uid() and g.permission='manage' and g.revoked_at is null
      )
    )
  )
$$;
revoke all on function public.health_can_view(uuid),public.health_can_manage(uuid) from public,anon,authenticated;
grant execute on function public.health_can_view(uuid),public.health_can_manage(uuid) to authenticated;

alter table public.health_profiles enable row level security;
alter table public.health_access_grants enable row level security;
alter table public.health_observations enable row level security;
alter table public.health_records enable row level security;
alter table public.health_appointments enable row level security;
alter table public.health_access_audit enable row level security;
alter table public.health_mutation_receipts enable row level security;
revoke all on public.health_profiles,public.health_access_grants,public.health_observations,public.health_records,public.health_appointments,public.health_access_audit,public.health_mutation_receipts from public,anon,authenticated;
grant select on public.health_profiles,public.health_access_grants,public.health_observations,public.health_records,public.health_appointments,public.health_access_audit to authenticated;
create policy health_profile_read on public.health_profiles for select to authenticated using(public.health_can_view(id));
create policy health_grant_read on public.health_access_grants for select to authenticated using(public.health_can_view(profile_id) and (grantee_id=auth.uid() or exists(select 1 from public.health_profiles p where p.id=profile_id and p.owner_id=auth.uid())));
create policy health_observation_read on public.health_observations for select to authenticated using(public.health_can_view(profile_id));
create policy health_record_read on public.health_records for select to authenticated using(public.health_can_view(profile_id));
create policy health_appointment_read on public.health_appointments for select to authenticated using(public.health_can_view(profile_id));
create policy health_audit_owner_read on public.health_access_audit for select to authenticated using(exists(select 1 from public.health_profiles p where p.id=profile_id and p.owner_id=auth.uid()));

create function public.load_health(p_household uuid,p_profile uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; selected public.health_profiles;
begin
  if not public.is_household_member(p_household) then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  if p_profile is not null then
    select * into selected from public.health_profiles p where p.id=p_profile and public.health_can_view(p.id) and (
      p.owner_id=auth.uid() or exists(select 1 from public.health_access_grants g where g.profile_id=p.id and g.household_id=p_household and g.grantee_id=auth.uid() and g.revoked_at is null)
    );
    if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
    insert into public.health_access_audit(profile_id,actor_id,action) values(selected.id,auth.uid(),'viewed');
  end if;
  select jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(to_jsonb(x) order by x.display_name,x.id) from (
      select distinct p.* from public.health_profiles p where p.owner_id=auth.uid() or exists(
        select 1 from public.health_access_grants g where g.profile_id=p.id and g.household_id=p_household and g.grantee_id=auth.uid() and g.revoked_at is null and public.health_can_view(p.id)
      )
    ) x),'[]'::jsonb),
    'grants',case when selected.id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(g) order by g.granted_at) from public.health_access_grants g where g.profile_id=selected.id and g.revoked_at is null and (selected.owner_id=auth.uid() or g.grantee_id=auth.uid())),'[]'::jsonb) end,
    'observations',case when selected.id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(o) order by o.observed_at desc,o.id) from public.health_observations o where o.profile_id=selected.id and o.archived_at is null),'[]'::jsonb) end,
    'records',case when selected.id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.title,r.id) from public.health_records r where r.profile_id=selected.id and r.archived_at is null),'[]'::jsonb) end,
    'appointments',case when selected.id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(a) order by a.starts_at desc,a.id) from public.health_appointments a where a.profile_id=selected.id and a.archived_at is null),'[]'::jsonb) end
  ) into result;
  return result;
end $$;
revoke all on function public.load_health(uuid,uuid) from public,anon,authenticated;
grant execute on function public.load_health(uuid,uuid) to authenticated;

create function public.mutate_health(p_household uuid,p_profile uuid,p_request uuid,p_operation text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.health_profiles; prior public.health_mutation_receipts; result jsonb; req jsonb:=jsonb_build_object('operation',p_operation,'data',p_data);
  target uuid; expected integer; v_kind text; v_unit text; occurred timestamptz; permission text;
begin
  if auth.uid() is null or not public.is_household_member(p_household) then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  if p_request is null or p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>30000 then raise exception 'INVALID_INPUT'; end if;
  if p_operation='profile_create' then
    if p_profile is not null or coalesce((p_data->>'adult_confirmed')::boolean,false) is not true or p_data->>'consent_version'<>'health-v1' then raise exception 'ADULT_CONSENT_REQUIRED'; end if;
    if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_data->>'timezone') then raise exception 'INVALID_TIMEZONE'; end if;
    insert into public.health_profiles(owner_id,display_name,timezone,adult_attested_at,consent_version)
      values(auth.uid(),p_data->>'display_name',p_data->>'timezone',now(),p_data->>'consent_version') returning * into p;
    result:=jsonb_build_object('id',p.id,'version',p.version);
    insert into public.health_mutation_receipts(profile_id,actor_id,request_id,request,result) values(p.id,auth.uid(),p_request,req,result);
    insert into public.health_access_audit(profile_id,actor_id,action) values(p.id,auth.uid(),'profile_created');
    return result;
  end if;
  select * into p from public.health_profiles where id=p_profile for update;
  if not found or not public.health_can_manage(p.id) then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  select * into prior from public.health_mutation_receipts where profile_id=p.id and actor_id=auth.uid() and request_id=p_request;
  if found then if prior.request<>req then raise exception 'REQUEST_REUSED'; end if; return prior.result; end if;
  expected:=nullif(p_data->>'version','')::integer;
  target:=nullif(p_data->>'id','')::uuid;
  if p_operation='profile_update' then
    if p.owner_id<>auth.uid() or p.version is distinct from expected then raise exception 'CONFLICT'; end if;
    if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_data->>'timezone') then raise exception 'INVALID_TIMEZONE'; end if;
    update public.health_profiles set display_name=p_data->>'display_name',timezone=p_data->>'timezone',version=version+1,updated_at=now() where id=p.id returning * into p;
    result:=jsonb_build_object('id',p.id,'version',p.version);
  elsif p_operation in ('grant_set','grant_revoke') then
    if p.owner_id<>auth.uid() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
    target:=(p_data->>'grantee_id')::uuid;
    if target=auth.uid() or not exists(select 1 from public.household_members where household_id=p_household and user_id in (auth.uid(),target) group by household_id having count(*)=2) then raise exception 'INVALID_GRANTEE'; end if;
    if p_operation='grant_set' then
      permission:=p_data->>'permission'; if permission not in ('view','manage') then raise exception 'INVALID_PERMISSION'; end if;
      insert into public.health_access_grants(profile_id,household_id,grantee_id,permission,granted_by)
        values(p.id,p_household,target,permission,auth.uid())
        on conflict(profile_id,household_id,grantee_id) do update set permission=excluded.permission,granted_by=auth.uid(),granted_at=now(),revoked_at=null,version=public.health_access_grants.version+1;
      insert into public.health_access_audit(profile_id,actor_id,action,target_id) values(p.id,auth.uid(),'grant_changed',target);
    else
      update public.health_access_grants set revoked_at=now(),version=version+1 where profile_id=p.id and household_id=p_household and grantee_id=target and revoked_at is null;
      insert into public.health_access_audit(profile_id,actor_id,action,target_id) values(p.id,auth.uid(),'grant_revoked',target);
    end if;
    result:=jsonb_build_object('id',target);
  elsif p_operation='observation_save' then
    v_kind:=p_data->>'kind'; v_unit:=coalesce(p_data->>'unit',''); occurred:=(p_data->>'observed_at')::timestamptz;
    if v_kind not in ('weight','height','blood_pressure','heart_rate','blood_oxygen','temperature','blood_glucose','a1c','cholesterol','sleep','activity','pain','symptom','menstrual_cycle','custom') or occurred<'1900-01-01' or occurred>now()+interval '5 minutes' then raise exception 'INVALID_OBSERVATION'; end if;
    if (v_kind='blood_pressure')<>(nullif(p_data->>'value_secondary','') is not null) then raise exception 'INVALID_OBSERVATION'; end if;
    if v_kind in ('symptom','menstrual_cycle') and length(btrim(coalesce(p_data->>'value_text','')))=0 then raise exception 'INVALID_OBSERVATION'; end if;
    if v_kind not in ('symptom','menstrual_cycle') and nullif(p_data->>'value_primary','') is null then raise exception 'INVALID_OBSERVATION'; end if;
    if (v_kind='weight' and v_unit not in ('lb','kg')) or (v_kind='height' and v_unit not in ('cm','in')) or (v_kind='blood_pressure' and v_unit<>'mmHg') or (v_kind='heart_rate' and v_unit<>'bpm') or (v_kind='blood_oxygen' and v_unit<>'%') or (v_kind='temperature' and v_unit not in ('C','F')) or (v_kind in ('blood_glucose','cholesterol') and v_unit not in ('mg/dL','mmol/L')) or (v_kind='a1c' and v_unit<>'%') or (v_kind='sleep' and v_unit<>'minutes') or (v_kind='activity' and v_unit not in ('steps','minutes')) or (v_kind='pain' and v_unit<>'score') then raise exception 'INVALID_UNIT'; end if;
    if target is null then
      insert into public.health_observations(profile_id,kind,value_primary,value_secondary,value_text,unit,source,reference_range,note,observed_at,created_by)
      values(p.id,v_kind,nullif(p_data->>'value_primary','')::numeric,nullif(p_data->>'value_secondary','')::numeric,coalesce(p_data->>'value_text',''),v_unit,coalesce(p_data->>'source','manual'),coalesce(p_data->>'reference_range',''),coalesce(p_data->>'note',''),occurred,auth.uid()) returning id,version into target,expected;
    else
      update public.health_observations set kind=v_kind,value_primary=nullif(p_data->>'value_primary','')::numeric,value_secondary=nullif(p_data->>'value_secondary','')::numeric,value_text=coalesce(p_data->>'value_text',''),unit=v_unit,source=coalesce(p_data->>'source','manual'),reference_range=coalesce(p_data->>'reference_range',''),note=coalesce(p_data->>'note',''),observed_at=occurred,version=version+1,updated_at=now()
      where id=target and profile_id=p.id and version=expected and archived_at is null returning version into expected;
      if not found then raise exception 'CONFLICT'; end if;
    end if;
    result:=jsonb_build_object('id',target,'version',expected);
  elsif p_operation='record_save' then
    v_kind:=p_data->>'kind'; if v_kind not in ('medication','allergy','condition','immunization','care_team','blood_type','insurance','emergency_contact') then raise exception 'INVALID_RECORD'; end if;
    if target is null then
      insert into public.health_records(profile_id,kind,title,detail,schedule,status,occurred_on,ended_on,created_by)
      values(p.id,v_kind,p_data->>'title',coalesce(p_data->>'detail',''),coalesce(p_data->>'schedule',''),coalesce(p_data->>'status','active'),nullif(p_data->>'occurred_on','')::date,nullif(p_data->>'ended_on','')::date,auth.uid()) returning id,version into target,expected;
    else
      update public.health_records set kind=v_kind,title=p_data->>'title',detail=coalesce(p_data->>'detail',''),schedule=coalesce(p_data->>'schedule',''),status=coalesce(p_data->>'status','active'),occurred_on=nullif(p_data->>'occurred_on','')::date,ended_on=nullif(p_data->>'ended_on','')::date,version=version+1,updated_at=now()
      where id=target and profile_id=p.id and version=expected and archived_at is null returning version into expected;
      if not found then raise exception 'CONFLICT'; end if;
    end if;
    result:=jsonb_build_object('id',target,'version',expected);
  elsif p_operation='appointment_save' then
    occurred:=(p_data->>'starts_at')::timestamptz; if occurred<'1900-01-01' or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_data->>'timezone') then raise exception 'INVALID_APPOINTMENT'; end if;
    if target is null then
      insert into public.health_appointments(profile_id,title,clinician,facility,starts_at,timezone,status,reason,preparation,visit_note,created_by)
      values(p.id,p_data->>'title',coalesce(p_data->>'clinician',''),coalesce(p_data->>'facility',''),occurred,p_data->>'timezone',coalesce(p_data->>'status','upcoming'),coalesce(p_data->>'reason',''),coalesce(p_data->>'preparation',''),coalesce(p_data->>'visit_note',''),auth.uid()) returning id,version into target,expected;
    else
      update public.health_appointments set title=p_data->>'title',clinician=coalesce(p_data->>'clinician',''),facility=coalesce(p_data->>'facility',''),starts_at=occurred,timezone=p_data->>'timezone',status=coalesce(p_data->>'status','upcoming'),reason=coalesce(p_data->>'reason',''),preparation=coalesce(p_data->>'preparation',''),visit_note=coalesce(p_data->>'visit_note',''),version=version+1,updated_at=now()
      where id=target and profile_id=p.id and version=expected and archived_at is null returning version into expected;
      if not found then raise exception 'CONFLICT'; end if;
    end if;
    result:=jsonb_build_object('id',target,'version',expected);
  else raise exception 'INVALID_OPERATION'; end if;
  if p_operation not in ('grant_set','grant_revoke') then insert into public.health_access_audit(profile_id,actor_id,action,target_id) values(p.id,auth.uid(),'record_changed',target); end if;
  insert into public.health_mutation_receipts(profile_id,actor_id,request_id,request,result) values(p.id,auth.uid(),p_request,req,result);
  return result;
end $$;
revoke all on function public.mutate_health(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_health(uuid,uuid,uuid,text,jsonb) to authenticated;

create function public.export_health(p_household uuid,p_profile uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.health_profiles; result jsonb;
begin
  if auth.uid() is null or not public.is_household_member(p_household) then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  select * into p from public.health_profiles where id=p_profile and owner_id=auth.uid();
  if not found then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  select jsonb_build_object(
    'exported_at',now(),
    'profile',to_jsonb(p),
    'observations',coalesce((select jsonb_agg(to_jsonb(o) order by o.observed_at,o.id) from public.health_observations o where o.profile_id=p.id and o.archived_at is null),'[]'::jsonb),
    'records',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.title,r.id) from public.health_records r where r.profile_id=p.id and r.archived_at is null),'[]'::jsonb),
    'appointments',coalesce((select jsonb_agg(to_jsonb(a) order by a.starts_at,a.id) from public.health_appointments a where a.profile_id=p.id and a.archived_at is null),'[]'::jsonb),
    'active_sharing',coalesce((select jsonb_agg(jsonb_build_object('household_id',g.household_id,'grantee_id',g.grantee_id,'permission',g.permission,'granted_at',g.granted_at)) from public.health_access_grants g where g.profile_id=p.id and g.revoked_at is null),'[]'::jsonb)
  ) into result;
  insert into public.health_access_audit(profile_id,actor_id,action) values(p.id,auth.uid(),'exported');
  return result;
end $$;
revoke all on function public.export_health(uuid,uuid) from public,anon,authenticated;
grant execute on function public.export_health(uuid,uuid) to authenticated;

create function public.delete_health_profile(p_household uuid,p_profile uuid,p_confirmation text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_household_member(p_household) or p_confirmation<>'DELETE MY HEALTH PROFILE' then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  delete from public.health_profiles where id=p_profile and owner_id=auth.uid();
  if not found then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  return true;
end $$;
revoke all on function public.delete_health_profile(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.delete_health_profile(uuid,uuid,text) to authenticated;
