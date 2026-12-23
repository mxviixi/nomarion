-- Remember the owner’s first guided-entry visit without storing browser health data.
alter table public.health_profiles add column guided_entry_seen_at timestamptz;

create or replace function public.mutate_health(p_household uuid,p_profile uuid,p_request uuid,p_operation text,p_data jsonb)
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
  if p_operation='guide_seen' then
    if p.owner_id<>auth.uid() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
    update public.health_profiles set guided_entry_seen_at=coalesce(guided_entry_seen_at,now()) where id=p.id;
    result:=jsonb_build_object('id',p.id);
  elsif p_operation='profile_update' then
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
  if p_operation not in ('grant_set','grant_revoke','guide_seen') then insert into public.health_access_audit(profile_id,actor_id,action,target_id) values(p.id,auth.uid(),'record_changed',target); end if;
  insert into public.health_mutation_receipts(profile_id,actor_id,request_id,request,result) values(p.id,auth.uid(),p_request,req,result);
  return result;
end $$;
revoke all on function public.mutate_health(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_health(uuid,uuid,uuid,text,jsonb) to authenticated;
