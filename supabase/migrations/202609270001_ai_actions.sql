-- Typed, editable Luna actions. Existing Finance proposal columns and RPC remain
-- available so older clients can finish proposals created before this migration.
alter table public.ai_runtime_policy add column action_writes_enabled boolean not null default false;
alter table public.ai_runtime_policy add column automatic_actions_enabled boolean not null default false;
alter table public.ai_proposals alter column expected_version set default 0;
alter table public.ai_proposals alter column before_plan drop not null;
alter table public.ai_proposals alter column plan drop not null;
alter table public.ai_proposals drop constraint ai_proposals_plan_check;
alter table public.ai_proposals add column action_type text not null default 'finance.update_profile'
  check(action_type in ('finance.update_profile','fitness.create_workout','home.create_task','home.reschedule_task','notes.append_block'));
alter table public.ai_proposals add column payload jsonb;
alter table public.ai_proposals add column before_state jsonb;
alter table public.ai_proposals add column revision bigint not null default 1 check(revision > 0);
alter table public.ai_proposals add column review_required boolean not null default true;
alter table public.ai_proposals add column automatic_eligible boolean not null default false;
alter table public.ai_proposals add column preference_updated_at timestamptz;
alter table public.ai_proposals add column status text not null default 'pending'
  check(status in ('pending','applied','cancelled','expired'));
alter table public.ai_proposals add column receipt jsonb;
create function public.ai_valid_action_payload(p_type text,p jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(case p_type
  when 'finance.update_profile' then jsonb_typeof(p)='object' and p-ARRAY['plan']='{}'::jsonb and public.valid_financial_plan(p->'plan')
  when 'fitness.create_workout' then jsonb_typeof(p)='object' and p-ARRAY['title','date','minutes','details','source_plan']='{}'::jsonb
    and jsonb_typeof(p->'title')='string' and jsonb_typeof(p->'date')='string' and jsonb_typeof(p->'minutes')='number'
    and jsonb_typeof(p->'details')='string' and jsonb_typeof(p->'source_plan') in ('string','null')
    and length(btrim(p->>'title')) between 1 and 120 and length(p->>'details')<=5000
    and p->>'date' ~ '^\d{4}-\d{2}-\d{2}$' and (p->>'minutes')::numeric between 1 and 1440
    and (jsonb_typeof(p->'source_plan')='null' or p->>'source_plan' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  when 'home.create_task' then jsonb_typeof(p)='object' and p-ARRAY['title','due_date','location','instructions','item_id','assignee']='{}'::jsonb
    and jsonb_typeof(p->'title')='string' and jsonb_typeof(p->'due_date') in ('string','null')
    and jsonb_typeof(p->'location')='string' and jsonb_typeof(p->'instructions')='string'
    and jsonb_typeof(p->'item_id') in ('string','null') and jsonb_typeof(p->'assignee') in ('string','null')
    and length(btrim(p->>'title')) between 1 and 200 and length(p->>'location')<=200 and length(p->>'instructions')<=5000
    and (jsonb_typeof(p->'due_date')='null' or p->>'due_date' ~ '^\d{4}-\d{2}-\d{2}$')
    and (jsonb_typeof(p->'item_id')='null' or p->>'item_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    and (jsonb_typeof(p->'assignee')='null' or p->>'assignee' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  when 'home.reschedule_task' then jsonb_typeof(p)='object' and p-ARRAY['plan_id','plan_version','occurrence_version','due_date']='{}'::jsonb
    and jsonb_typeof(p->'plan_id')='string' and jsonb_typeof(p->'plan_version')='number'
    and jsonb_typeof(p->'occurrence_version')='number' and jsonb_typeof(p->'due_date')='string'
    and p->>'plan_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p->>'due_date' ~ '^\d{4}-\d{2}-\d{2}$' and p->>'plan_version' ~ '^\d+$' and p->>'occurrence_version' ~ '^\d+$'
    and (p->>'plan_version')::numeric>0 and (p->>'occurrence_version')::numeric>0
  when 'notes.append_block' then jsonb_typeof(p)='object' and p-ARRAY['note_id','expected_revision','kind','text','block_id']='{}'::jsonb
    and jsonb_typeof(p->'note_id')='string' and jsonb_typeof(p->'expected_revision')='number'
    and p->>'kind' in ('text','bullet','check') and jsonb_typeof(p->'text')='string'
    and jsonb_typeof(p->'block_id') in ('string','null')
    and p->>'note_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p->>'expected_revision' ~ '^\d+$' and (p->>'expected_revision')::numeric>0 and length(p->>'text') between 1 and 10000
    and (jsonb_typeof(p->'block_id')='null' or p->>'block_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  else false end,false)
$$;
revoke all on function public.ai_valid_action_payload(text,jsonb) from public,anon,authenticated;
grant execute on function public.ai_valid_action_payload(text,jsonb) to service_role;
alter table public.ai_proposals add constraint ai_proposal_shape check(
  public.ai_valid_action_payload(action_type,coalesce(payload,jsonb_build_object('plan',plan))) is true
);
update public.ai_proposals set payload=jsonb_build_object('plan',plan),before_state=before_plan where payload is null;

create table public.ai_action_preferences(
  user_id uuid not null references public.profiles(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  confirm_routine boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key(user_id,household_id)
);
create table public.ai_action_receipts(
  user_id uuid not null references public.profiles(id) on delete cascade,
  proposal_id uuid not null references public.ai_proposals(id) on delete cascade,
  request_id uuid not null,
  proposal_revision bigint not null,
  skip_review boolean not null default false,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id,request_id), unique(proposal_id)
);
alter table public.ai_action_preferences enable row level security;
alter table public.ai_action_receipts enable row level security;
revoke all on public.ai_action_preferences,public.ai_action_receipts from public,anon,authenticated;
grant select on public.ai_action_preferences,public.ai_action_receipts to authenticated;
create policy ai_action_preferences_read on public.ai_action_preferences for select to authenticated
  using(user_id=auth.uid() and public.is_household_member(household_id));
create policy ai_action_receipts_read on public.ai_action_receipts for select to authenticated
  using(user_id=auth.uid() and exists(select 1 from public.ai_proposals p where p.id=proposal_id and public.ai_can_read(p.conversation_id)));

create function public.ai_action_preference(p_household uuid,p_confirm_routine boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v boolean; changed timestamptz;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for key share;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_confirm_routine is not null then
    insert into public.ai_action_preferences(user_id,household_id,confirm_routine)
      values(auth.uid(),p_household,p_confirm_routine)
      on conflict(user_id,household_id) do update set confirm_routine=excluded.confirm_routine,updated_at=now();
  end if;
  select confirm_routine,updated_at into v,changed from public.ai_action_preferences where user_id=auth.uid() and household_id=p_household;
  return jsonb_build_object('confirmRoutine',coalesce(v,true),'updatedAt',changed);
end $$;

create function public.ai_update_action_proposal(p_id uuid,p_revision bigint,p_payload jsonb)
returns public.ai_proposals language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals;
begin
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) then raise exception 'NOT_FOUND'; end if;
  if p.status<>'pending' or p.applied_at is not null or p.expires_at<=now() then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
  -- A retry after a committed response loss returns the already-edited revision.
  if p.revision=p_revision+1 and p.payload=p_payload then return p; end if;
  if p.revision<>p_revision then raise exception 'PROPOSAL_CONFLICT'; end if;
  if octet_length(p_payload::text)>30000 or not public.ai_valid_action_payload(p.action_type,p_payload) then raise exception 'INVALID_ACTION'; end if;
  if p.action_type='home.reschedule_task' and (p_payload->'plan_id' is distinct from p.payload->'plan_id'
      or p_payload->'plan_version' is distinct from p.payload->'plan_version'
      or p_payload->'occurrence_version' is distinct from p.payload->'occurrence_version') then raise exception 'ACTION_TARGET_IMMUTABLE'; end if;
  if p.action_type='notes.append_block' and (p_payload->'note_id' is distinct from p.payload->'note_id'
      or p_payload->'expected_revision' is distinct from p.payload->'expected_revision'
      or p_payload->'block_id' is distinct from p.payload->'block_id') then raise exception 'ACTION_TARGET_IMMUTABLE'; end if;
  if p.action_type='finance.update_profile' then
    if not public.valid_financial_plan(p_payload->'plan') then raise exception 'INVALID_ACTION'; end if;
    update public.ai_proposals set payload=p_payload,plan=p_payload->'plan',revision=revision+1 where id=p_id returning * into p;
  else
    update public.ai_proposals set payload=p_payload,revision=revision+1,review_required=true,
      automatic_eligible=false,preference_updated_at=null where id=p_id returning * into p;
  end if;
  return p;
end $$;

create function public.ai_cancel_action_proposal(p_id uuid,p_revision bigint)
returns public.ai_proposals language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals;
begin
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) then raise exception 'NOT_FOUND'; end if;
  if p.revision<>p_revision then raise exception 'PROPOSAL_CONFLICT'; end if;
  if p.status='applied' then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
  update public.ai_proposals set status='cancelled' where id=p_id returning * into p;
  return p;
end $$;

create function public.ai_execute_action_proposal(p_id uuid,p_revision bigint,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals; c public.ai_conversations; prior public.ai_action_receipts; r jsonb; domain_result jsonb;
  action_id uuid; block_id uuid; expected integer; current_revision bigint;
begin
  if p_request is null then raise exception 'INVALID_REQUEST'; end if;
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) then raise exception 'NOT_FOUND'; end if;
  if p.action_type<>'finance.update_profile' and not coalesce((select action_writes_enabled from public.ai_runtime_policy where singleton),false) then
    raise exception 'WRITES_DISABLED';
  end if;
  select * into prior from public.ai_action_receipts where user_id=auth.uid() and request_id=p_request;
  if found then
    if prior.proposal_id<>p_id or prior.proposal_revision<>p_revision then raise exception 'REQUEST_REUSED'; end if;
    return prior.result;
  end if;
  select * into c from public.ai_conversations where id=p.conversation_id;
  if p.revision<>p_revision then raise exception 'PROPOSAL_CONFLICT'; end if;
  if p.status='applied' then
    r:=p.receipt;
    if r is null then select result into r from public.ai_action_receipts where proposal_id=p.id; end if;
    if r is null then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
    return r;
  end if;
  if p.status<>'pending' or p.expires_at<=now() then raise exception 'PROPOSAL_UNAVAILABLE'; end if;
  if p.action_type='finance.update_profile' then
    domain_result:=to_jsonb(public.save_financial_profile_checked(c.household_id,p.plan,p.expected_version));
  elsif p.action_type='fitness.create_workout' then
    action_id:=coalesce(nullif(p.payload->>'id','')::uuid,p.id);
    domain_result:=public.save_fitness_entry(c.household_id,action_id,0,
      jsonb_build_object('kind','workout','title',p.payload->>'title','date',p.payload->>'date',
        'minutes',p.payload->'minutes','details',coalesce(p.payload->>'details',''),'target',1,'current',1,
        'unit','workout','source_plan',p.payload->'source_plan'));
  elsif p.action_type='home.create_task' then
    domain_result:=public.mutate_home(c.household_id,p.id,'plan_save',
      jsonb_build_object('id','', 'version',0,'kind','maintenance','title',p.payload->>'title',
        'item_id',coalesce(p.payload->>'item_id',''),'location',coalesce(p.payload->>'location',''),
        'instructions',coalesce(p.payload->>'instructions',''),'assignee',coalesce(p.payload->>'assignee',''),
        'repeat_unit','none','repeat_every',1,'repeat_mode','completion','due_date',coalesce(p.payload->>'due_date',''),
        'quantity',0,'supplies','[]'::jsonb));
  elsif p.action_type='home.reschedule_task' then
    expected:=(p.payload->>'plan_version')::integer;
    domain_result:=public.mutate_home(c.household_id,p.id,'reschedule',
      jsonb_build_object('id',p.payload->>'plan_id','version',expected,
        'occurrence_version',(p.payload->>'occurrence_version')::integer,'due_date',p.payload->>'due_date'));
  elsif p.action_type='notes.append_block' then
    if not exists(select 1 from public.household_notes n where n.id=(p.payload->>'note_id')::uuid and n.household_id=c.household_id) then
      raise exception 'ACTION_TARGET_UNAVAILABLE';
    end if;
    select revision into current_revision from public.household_notes where id=(p.payload->>'note_id')::uuid for update;
    if current_revision is distinct from (p.payload->>'expected_revision')::bigint then raise exception 'NOTE_CONFLICT'; end if;
    action_id:=coalesce(nullif(p.payload->>'block_id','')::uuid,p.id);
    domain_result:=public.mutate_household_note((p.payload->>'note_id')::uuid,p.id,'add',
      (p.payload->>'expected_revision')::bigint,action_id,
      jsonb_build_object('kind',coalesce(p.payload->>'kind','text'),'text',p.payload->>'text'));
    if coalesce((domain_result->>'conflict')::boolean,false) then raise exception 'NOTE_CONFLICT'; end if;
    domain_result:=jsonb_build_object('note_id',p.payload->>'note_id','revision',domain_result->'note'->'revision');
  else raise exception 'INVALID_ACTION';
  end if;
  r:=jsonb_build_object('proposalId',p.id,'status','applied','actionType',p.action_type,'result',domain_result);
  insert into public.ai_action_receipts(user_id,proposal_id,request_id,proposal_revision,result)
    values(auth.uid(),p.id,p_request,p.revision,r);
  update public.ai_proposals set status='applied',applied_at=now(),receipt=r where id=p.id;
  return r;
end $$;

create function public.ai_execute_action_proposal_with_preference(p_id uuid,p_revision bigint,p_request uuid,p_skip_review boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior public.ai_action_receipts; result jsonb; h uuid; proposal_row public.ai_proposals;
begin
  if p_skip_review is null then raise exception 'INVALID_REQUEST'; end if;
  select * into proposal_row from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(proposal_row.conversation_id) then raise exception 'NOT_FOUND'; end if;
  if proposal_row.revision<>p_revision then raise exception 'PROPOSAL_CONFLICT'; end if;
  select * into prior from public.ai_action_receipts where user_id=auth.uid() and request_id=p_request;
  if found and (prior.proposal_id<>p_id or prior.proposal_revision<>p_revision or prior.skip_review is distinct from p_skip_review) then
    raise exception 'REQUEST_REUSED';
  end if;
  if found then return prior.result; end if;
  -- A retry under a newly generated request id may retrieve the receipt, but must
  -- never change a preference the user could have re-enabled meanwhile.
  if proposal_row.status='applied' then return proposal_row.receipt; end if;
  result:=public.ai_execute_action_proposal(p_id,p_revision,p_request);
  if p_skip_review then
    update public.ai_action_receipts set skip_review=true where user_id=auth.uid() and request_id=p_request;
    select c.household_id into h from public.ai_proposals proposal_table join public.ai_conversations c on c.id=proposal_table.conversation_id where proposal_table.id=p_id;
    insert into public.ai_action_preferences(user_id,household_id,confirm_routine)
      values(auth.uid(),h,false) on conflict(user_id,household_id) do update set confirm_routine=false,updated_at=now();
  end if;
  return result;
end $$;

create function public.ai_execute_action_proposal_auto(p_id uuid,p_revision bigint,p_request uuid,p_preference_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals; c public.ai_conversations; pref public.ai_action_preferences; policy public.ai_runtime_policy;
begin
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) then raise exception 'NOT_FOUND'; end if;
  select * into policy from public.ai_runtime_policy where singleton;
  if not policy.action_writes_enabled or not policy.automatic_actions_enabled then raise exception 'AUTOMATIC_ACTIONS_DISABLED'; end if;
  if p.review_required or not p.automatic_eligible or p.preference_updated_at is distinct from p_preference_updated_at then
    raise exception 'REVIEW_REQUIRED';
  end if;
  if p.action_type not in ('fitness.create_workout','home.create_task','home.reschedule_task','notes.append_block') then
    raise exception 'REVIEW_REQUIRED';
  end if;
  select * into c from public.ai_conversations where id=p.conversation_id;
  select * into pref from public.ai_action_preferences where user_id=auth.uid() and household_id=c.household_id for update;
  if not found or pref.confirm_routine or pref.updated_at is distinct from p_preference_updated_at then raise exception 'REVIEW_REQUIRED'; end if;
  return public.ai_execute_action_proposal(p_id,p_revision,p_request);
end $$;

-- Preserve the legacy Finance apply endpoint while sharing the new receipt path.
create or replace function public.ai_apply_proposal(p_id uuid) returns public.financial_profiles language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals; h uuid; result public.financial_profiles;
begin
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) or p.action_type<>'finance.update_profile' then raise exception 'NOT_FOUND'; end if;
  select household_id into h from public.ai_conversations where id=p.conversation_id;
  if p.applied_at is not null then select * into result from public.financial_profiles where household_id=h and user_id=auth.uid(); return result; end if;
  if p.expires_at<=now() or p.status<>'pending' then raise exception 'PROPOSAL_EXPIRED'; end if;
  result:=public.save_financial_profile_checked(h,p.plan,p.expected_version);
  update public.ai_proposals set applied_at=now(),status='applied',
    receipt=jsonb_build_object('proposalId',p.id,'status','applied','actionType',p.action_type,'result',to_jsonb(result))
    where id=p_id; return result;
end $$;

revoke all on function public.ai_action_preference(uuid,boolean),public.ai_update_action_proposal(uuid,bigint,jsonb),
 public.ai_cancel_action_proposal(uuid,bigint),public.ai_execute_action_proposal(uuid,bigint,uuid),
 public.ai_execute_action_proposal_with_preference(uuid,bigint,uuid,boolean),
 public.ai_execute_action_proposal_auto(uuid,bigint,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.ai_action_preference(uuid,boolean),public.ai_update_action_proposal(uuid,bigint,jsonb),
 public.ai_cancel_action_proposal(uuid,bigint),
 public.ai_execute_action_proposal_with_preference(uuid,bigint,uuid,boolean),
 public.ai_execute_action_proposal_auto(uuid,bigint,uuid,timestamptz) to authenticated;
