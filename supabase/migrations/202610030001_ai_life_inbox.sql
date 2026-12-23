-- Review-only Luna capture into the current user's personal Life Inbox.
-- This intentionally does not participate in automatic/routine execution.
alter table public.ai_proposals drop constraint ai_proposals_action_type_check;
alter table public.ai_proposals add constraint ai_proposals_action_type_check check(action_type in (
  'finance.update_profile','fitness.create_workout','home.create_task',
  'home.reschedule_task','notes.append_block','life.create_inbox','life.update_capacity'
));

alter function public.ai_valid_action_payload(text,jsonb) rename to ai_valid_action_payload_legacy;
create function public.ai_valid_action_payload(p_type text,p jsonb) returns boolean
language sql immutable set search_path='' as $$
 select case when p_type not in ('life.create_inbox','life.update_capacity')
  then public.ai_valid_action_payload_legacy(p_type,p)
  when p_type='life.update_capacity' then coalesce(jsonb_typeof(p)='object'
    and p-ARRAY['max_items','max_minutes','expected_version']='{}'::jsonb
    and p->>'max_items' ~ '^\d+$' and (p->>'max_items')::integer between 1 and 20
    and p->>'max_minutes' ~ '^\d+$' and (p->>'max_minutes')::integer between 15 and 1440
    and p->>'expected_version' ~ '^\d+$' and (p->>'expected_version')::integer>=0,false)
  else coalesce(
    jsonb_typeof(p)='object'
    and p-ARRAY['title','details','scheduled_date','scheduled_time','timezone','estimated_minutes']='{}'::jsonb
    and jsonb_typeof(p->'title')='string'
    and jsonb_typeof(p->'details')='string'
    and jsonb_typeof(p->'scheduled_date') in ('string','null')
    and jsonb_typeof(p->'scheduled_time') in ('string','null')
    and jsonb_typeof(p->'timezone')='string'
    and jsonb_typeof(p->'estimated_minutes') in ('number','null')
    and length(btrim(p->>'title')) between 1 and 160
    and length(p->>'details')<=5000
    and (jsonb_typeof(p->'scheduled_date')='null' or p->>'scheduled_date' ~ '^\d{4}-\d{2}-\d{2}$')
    and (jsonb_typeof(p->'scheduled_time')='null' or p->>'scheduled_time' ~ '^([01]\d|2[0-3]):[0-5]\d$')
    and not (jsonb_typeof(p->'scheduled_time')='string' and jsonb_typeof(p->'scheduled_date')='null')
    and length(p->>'timezone') between 1 and 100
    and (jsonb_typeof(p->'estimated_minutes')='null' or
      (p->>'estimated_minutes' ~ '^\d+$' and (p->>'estimated_minutes')::numeric between 1 and 1440)),false)
 end
$$;
revoke all on function public.ai_valid_action_payload(text,jsonb) from public,anon,authenticated;
grant execute on function public.ai_valid_action_payload(text,jsonb) to service_role;

alter table public.ai_proposals drop constraint ai_proposal_shape;
alter table public.ai_proposals add constraint ai_proposal_shape check(
  public.ai_valid_action_payload(action_type,coalesce(payload,jsonb_build_object('plan',plan))) is true
);

create function public.ai_execute_life_inbox_proposal(p_id uuid,p_revision bigint,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  p public.ai_proposals; c public.ai_conversations; prior public.ai_action_receipts;
  domain_result jsonb; result jsonb;
begin
  if p_request is null then raise exception 'INVALID_REQUEST'; end if;
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) or p.action_type not in ('life.create_inbox','life.update_capacity') then
    raise exception 'NOT_FOUND';
  end if;
  if not coalesce((select action_writes_enabled from public.ai_runtime_policy where singleton),false) then
    raise exception 'WRITES_DISABLED';
  end if;
  select * into prior from public.ai_action_receipts where user_id=auth.uid() and request_id=p_request;
  if found then
    if prior.proposal_id<>p_id or prior.proposal_revision<>p_revision then raise exception 'REQUEST_REUSED'; end if;
    return prior.result;
  end if;
  if p.revision<>p_revision then raise exception 'PROPOSAL_CONFLICT'; end if;
  if p.status='applied' then
    if p.receipt is null then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
    return p.receipt;
  end if;
  if p.status<>'pending' or p.expires_at<=now() then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
  if not p.review_required or p.automatic_eligible then raise exception 'REVIEW_REQUIRED'; end if;
  if not public.ai_valid_action_payload(p.action_type,p.payload) then raise exception 'INVALID_ACTION'; end if;
  select * into c from public.ai_conversations where id=p.conversation_id;
  if p.action_type='life.update_capacity' then
    domain_result:=to_jsonb(public.save_life_daily_capacity(c.household_id,p.id,(p.payload->>'expected_version')::integer,(p.payload->>'max_items')::integer,(p.payload->>'max_minutes')::integer));
  else
  domain_result:=public.mutate_life(c.household_id,p.id,'inbox_save',jsonb_build_object(
    'id',p.id,'version',0,'title',p.payload->>'title','details',p.payload->>'details',
    'visibility','personal','visibility_confirmed',false,
    'date',coalesce(p.payload->>'scheduled_date',''),'time',coalesce(p.payload->>'scheduled_time',''),
    'timezone',p.payload->>'timezone','estimated_minutes',coalesce(p.payload->>'estimated_minutes',''),
    'assignee_id',auth.uid()
  ));
  end if;
  result:=jsonb_build_object('proposalId',p.id,'status','applied','actionType',p.action_type,'result',domain_result);
  insert into public.ai_action_receipts(user_id,proposal_id,request_id,proposal_revision,result)
    values(auth.uid(),p.id,p_request,p.revision,result);
  update public.ai_proposals set status='applied',applied_at=now(),receipt=result where id=p.id;
  return result;
end $$;
revoke all on function public.ai_execute_life_inbox_proposal(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.ai_execute_life_inbox_proposal(uuid,bigint,uuid) to authenticated;
