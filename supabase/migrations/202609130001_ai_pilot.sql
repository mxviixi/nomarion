-- Production pilot: model access and the shared ceiling are not plan entitlements.
create table public.ai_runtime_policy (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default true,
  monthly_cap bigint not null default 50000000 check(monthly_cap between 0 and 50000000),
  allowed_models text[] not null default array['gpt-5.6-luna']
    check(allowed_models <@ array['gpt-5.6-luna']::text[])
);
insert into public.ai_runtime_policy(singleton) values(true);
alter table public.ai_runtime_policy enable row level security;
revoke all on public.ai_runtime_policy from public,anon,authenticated;
grant select,update on public.ai_runtime_policy to service_role;

alter function public.ai_start_run(uuid,uuid,uuid,text,text) rename to ai_start_run_internal;
revoke all on function public.ai_start_run_internal(uuid,uuid,uuid,text,text) from service_role;
create function public.ai_start_run(p_user uuid,p_conversation uuid,p_request uuid,p_model text,p_message text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare policy public.ai_runtime_policy;
begin
  select * into policy from public.ai_runtime_policy where singleton;
  if not found or not policy.enabled or policy.monthly_cap=0 then raise exception 'AI_NOT_CONFIGURED'; end if;
  if p_model is null or not(p_model=any(policy.allowed_models)) then raise exception 'PLAN_MODEL_DENIED'; end if;
  return public.ai_start_run_internal(p_user,p_conversation,p_request,p_model,p_message);
end $$;

alter function public.ai_reserve(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint) rename to ai_reserve_internal;
revoke all on function public.ai_reserve_internal(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint) from service_role;
create function public.ai_reserve(p_user uuid,p_run uuid,p_step uuid,p_ordinal integer,p_amount bigint,p_wallet boolean,p_price jsonb,p_global_cap bigint) returns void
language plpgsql security definer set search_path='' as $$
declare policy public.ai_runtime_policy; model text;
begin
  select * into policy from public.ai_runtime_policy where singleton;
  if not found or not policy.enabled or policy.monthly_cap=0 then raise exception 'AI_NOT_CONFIGURED'; end if;
  select r.model into model from public.ai_runs r where r.id=p_run and r.user_id=p_user;
  if model is null or not(model=any(policy.allowed_models)) then raise exception 'PLAN_MODEL_DENIED'; end if;
  if p_global_cap is null or p_amount is null then raise exception 'INVALID_BUDGET'; end if;
  perform public.ai_reserve_internal(p_user,p_run,p_step,p_ordinal,p_amount,p_wallet,p_price,least(policy.monthly_cap,p_global_cap));
end $$;
revoke all on function public.ai_start_run(uuid,uuid,uuid,text,text),public.ai_reserve(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.ai_start_run(uuid,uuid,uuid,text,text),public.ai_reserve(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint) to service_role;

create table public.ai_operational_alerts (
  source text primary key,
  kind text not null,
  amount bigint not null default 0,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.ai_operational_alerts enable row level security;
revoke all on public.ai_operational_alerts from public,anon,authenticated;
grant select,update on public.ai_operational_alerts to service_role;

-- The provider is called with store:false. Unknown responses cannot be retrieved.
-- Do not retry them or pretend their cost is zero. Release the user's reservation
-- while retaining its full upper bound as organization spend, with an audit alert.
create function public.ai_maintenance() returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.ai_steps; n integer:=0; purged integer:=0;
begin
  for s in select st.* from public.ai_steps st join public.ai_runs r on r.id=st.run_id
    where st.state='reserved' and r.created_at<now()-interval '15 minutes'
    order by st.global_start,st.run_id,st.ordinal loop
    perform 1 from public.ai_global_periods where starts=s.global_start for update;
    perform 1 from public.ai_accounts where user_id=(select user_id from public.ai_runs where id=s.run_id) for update;
    select * into s from public.ai_steps where id=s.id for update;
    if s.state='settled' then continue; end if;
    perform public.ai_settle(s.id,0,jsonb_build_object('recovery','unknown_provider_outcome','global_upper_bound',s.reserved),null);
    update public.ai_global_periods set used=used+s.reserved where starts=s.global_start;
    insert into public.ai_operational_alerts(source,kind,amount) values(s.id::text,'UNKNOWN_PROVIDER_COST',s.reserved) on conflict do nothing;
    n:=n+1;
  end loop;
  update public.ai_runs set state=case when cancel_requested then 'cancelled' else 'failed' end,error='RUN_RECOVERED'
    where state in ('pending','running','uncertain') and created_at<now()-interval '15 minutes';

  -- Removed household members lose retained transcript content as well as RLS
  -- access. Keep only tombstones and metering records, never household text.
  update public.ai_conversations c set deleted_at=now(),title='Deleted conversation'
    where deleted_at is null and not exists(select 1 from public.household_members m where m.household_id=c.household_id and m.user_id=c.user_id)
    and not exists(select 1 from public.ai_runs r where r.conversation_id=c.id and r.state in ('pending','running','uncertain'));
  delete from public.ai_attachments a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null;
  get diagnostics purged=row_count;
  delete from public.ai_messages a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null;
  delete from public.ai_proposals a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null;
  -- Uploads abandoned before any message are automatically reclaimed.
  delete from public.ai_attachments a where a.created_at<now()-interval '1 day'
    and not exists(select 1 from public.ai_messages m where m.conversation_id=a.conversation_id);
  delete from public.ai_proposals where expires_at<now()-interval '30 days';
  insert into public.ai_operational_alerts(source,kind,amount)
    select 'budget:'||g.starts::text,'MONTHLY_BUDGET_80_PERCENT',g.used+g.held from public.ai_global_periods g,public.ai_runtime_policy p
    where g.starts=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC' and g.used+g.held>=p.monthly_cap*0.8
    on conflict do nothing;
  return jsonb_build_object('recovered',n,'purgedAttachments',purged);
end $$;
revoke all on function public.ai_maintenance() from public,anon,authenticated;
grant execute on function public.ai_maintenance() to service_role;
