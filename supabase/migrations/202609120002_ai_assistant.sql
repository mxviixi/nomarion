-- Trusted metering functions are callable by service_role only. Domain access
-- continues to use the caller JWT and household RLS. Amounts are micro-USD.
create table public.ai_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tier text not null default 'base' check(tier in ('base','premium','max')),
  paid_start timestamptz, paid_end timestamptz, customer_id text unique,
  subscription_id text unique, billing_version bigint not null default 0
);
create table public.ai_periods (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.ai_accounts(user_id) on delete cascade,
  kind text not null check(kind in ('week','month')), starts timestamptz not null, ends timestamptz not null,
  allowance bigint not null check(allowance >= 0), used bigint not null default 0 check(used >= 0),
  held bigint not null default 0 check(held >= 0), unique(user_id,kind,starts), check(ends > starts)
);
create table public.ai_grants (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.ai_accounts(user_id),
  source text not null unique, amount bigint not null check(amount > 0), remaining bigint not null check(remaining >= 0),
  reversed boolean not null default false, review_required boolean not null default false, created_at timestamptz not null default now()
);
create table public.ai_period_carries (
  source_id uuid not null references public.ai_periods(id), target_id uuid not null references public.ai_periods(id),
  primary key(source_id,target_id), check(source_id<>target_id)
);
create table public.ai_global_periods (
  starts timestamptz primary key, used bigint not null default 0 check(used >= 0), held bigint not null default 0 check(held >= 0)
);
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references public.profiles(id),
  household_id uuid not null references public.households(id), title text not null default 'New conversation' check(length(title) between 1 and 100),
  focus text not null default 'household' check(focus in ('household','finance','home','health','travel','design')),
  created_at timestamptz not null default now(), deleted_at timestamptz
);
create table public.ai_runs (
  id uuid primary key, user_id uuid not null references public.ai_accounts(user_id), conversation_id uuid not null references public.ai_conversations(id),
  request_id uuid not null, state text not null default 'pending' check(state in ('pending','running','completed','failed','uncertain','cancelled')),
  model text not null, error text, cancel_requested boolean not null default false,
  created_at timestamptz not null default now(), unique(user_id,request_id)
);
create unique index ai_one_active_run on public.ai_runs(user_id) where state in ('pending','running','uncertain');
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.ai_conversations(id),
  run_id uuid references public.ai_runs(id), role text not null check(role in ('user','assistant')), content text not null check(octet_length(content) <= 100000),
  created_at timestamptz not null default now()
);
create table public.ai_steps (
  id uuid primary key, run_id uuid not null references public.ai_runs(id), ordinal integer not null check(ordinal between 0 and 3),
  week_id uuid not null references public.ai_periods(id), month_id uuid not null references public.ai_periods(id), global_start timestamptz not null references public.ai_global_periods(starts),
  reserved bigint not null check(reserved > 0), included bigint not null check(included >= 0), grants jsonb not null default '[]',
  price jsonb not null, state text not null default 'reserved' check(state in ('reserved','settled')),
  actual bigint, usage jsonb, provider_id text, unique(run_id,ordinal)
);
create table public.ai_ledger (
  id bigint generated always as identity primary key, user_id uuid not null references public.ai_accounts(user_id),
  source text not null unique, kind text not null, amount bigint not null, created_at timestamptz not null default now()
);
create table public.ai_attachments (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.ai_conversations(id),
  name text not null check(length(name) between 1 and 150), mime text not null check(mime in ('text/plain','text/csv','image/png','image/jpeg','application/pdf')),
  bytes integer not null check(bytes between 1 and 10485760), content text not null check(octet_length(content) <= 15000000),
  created_at timestamptz not null default now()
);
create table public.ai_proposals (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.ai_conversations(id),
  expected_version bigint not null, before_plan jsonb not null, plan jsonb not null check(public.valid_financial_plan(plan)),
  expires_at timestamptz not null default now() + interval '30 minutes', applied_at timestamptz
);
create table public.ai_billing_events (id text primary key, created_at timestamptz not null default now());

-- Private transcript helper checks current membership on every use, including after removal.
create function public.ai_can_read(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.ai_conversations c join public.household_members m on m.household_id=c.household_id and m.user_id=c.user_id
    where c.id=p_id and c.user_id=auth.uid() and c.deleted_at is null)
$$;
revoke all on function public.ai_can_read(uuid) from public,anon,authenticated;
grant execute on function public.ai_can_read(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['ai_accounts','ai_periods','ai_period_carries','ai_grants','ai_global_periods','ai_conversations','ai_runs','ai_messages','ai_steps','ai_ledger','ai_attachments','ai_proposals','ai_billing_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;
grant select on public.ai_accounts,public.ai_periods,public.ai_grants,public.ai_ledger,public.ai_conversations,public.ai_runs,public.ai_messages,public.ai_attachments,public.ai_proposals to authenticated;
grant insert (household_id,title,focus) on public.ai_conversations to authenticated;
create policy ai_account_read on public.ai_accounts for select to authenticated using(user_id=auth.uid());
create policy ai_period_read on public.ai_periods for select to authenticated using(user_id=auth.uid());
create policy ai_grant_read on public.ai_grants for select to authenticated using(user_id=auth.uid());
create policy ai_ledger_read on public.ai_ledger for select to authenticated using(user_id=auth.uid());
create policy ai_conversation_read on public.ai_conversations for select to authenticated using(user_id=auth.uid() and deleted_at is null and public.is_household_member(household_id));
create policy ai_conversation_create on public.ai_conversations for insert to authenticated with check(user_id=auth.uid() and public.is_household_member(household_id));
create policy ai_run_read on public.ai_runs for select to authenticated using(user_id=auth.uid() and public.ai_can_read(conversation_id));
create policy ai_message_read on public.ai_messages for select to authenticated using(public.ai_can_read(conversation_id));
create policy ai_attachment_read on public.ai_attachments for select to authenticated using(public.ai_can_read(conversation_id));
create policy ai_proposal_read on public.ai_proposals for select to authenticated using(public.ai_can_read(conversation_id));

-- Periods retain their identity after reset, so late settlement cannot debit a new allowance.
create function public.ai_entitlements(p_user uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.ai_accounts; anchor timestamptz; ms timestamptz; me timestamptz; ws timestamptz;
  w public.ai_periods; m public.ai_periods; t text; wl bigint; ml bigint;
begin
  insert into public.ai_accounts(user_id) values(p_user) on conflict do nothing;
  select * into a from public.ai_accounts where user_id=p_user for update;
  select created_at into anchor from public.profiles where id=p_user;
  t := case when a.paid_start <= now() and a.paid_end > now() then a.tier else 'base' end;
  wl := case t when 'max' then 5000000 when 'premium' then 2000000 else 350000 end;
  ml := case t when 'max' then 15000000 when 'premium' then 5000000 else 1000000 end;
  ws := date_trunc('week', now() at time zone 'UTC') at time zone 'UTC';
  if t <> 'base' then ms:=a.paid_start; me:=a.paid_end;
  else
    ms := (date_trunc('month',now() at time zone 'UTC') + (least(extract(day from anchor at time zone 'UTC')::int, extract(day from date_trunc('month',now() at time zone 'UTC') + interval '1 month - 1 day')::int)-1)*interval '1 day' + (anchor at time zone 'UTC')::time) at time zone 'UTC';
    if ms > now() then
      ms := (date_trunc('month',now() at time zone 'UTC') - interval '1 month' + (least(extract(day from anchor at time zone 'UTC')::int,extract(day from date_trunc('month',now() at time zone 'UTC') - interval '1 day')::int)-1)*interval '1 day' + (anchor at time zone 'UTC')::time) at time zone 'UTC';
    end if;
    me := (date_trunc('month', ms at time zone 'UTC') + interval '1 month' + (least(extract(day from anchor at time zone 'UTC')::int,extract(day from date_trunc('month',ms at time zone 'UTC') + interval '2 months - 1 day')::int)-1)*interval '1 day' + (anchor at time zone 'UTC')::time) at time zone 'UTC';
  end if;
  insert into public.ai_periods(user_id,kind,starts,ends,allowance) values(p_user,'week',ws,ws+interval '7 days',wl)
    on conflict(user_id,kind,starts) do update set allowance=excluded.allowance returning * into w;
  insert into public.ai_periods(user_id,kind,starts,ends,allowance) values(p_user,'month',ms,me,ml)
    on conflict(user_id,kind,starts) do update set allowance=excluded.allowance returning * into m;
  return jsonb_build_object('tier',t,'weekly',greatest(0,w.allowance-w.used-w.held),'monthly',greatest(0,m.allowance-m.used-m.held),
    'wallet',(select coalesce(sum(remaining),0) from public.ai_grants where user_id=p_user and not reversed),
    'weekEnd',w.ends,'monthEnd',m.ends,'weekId',w.id,'monthId',m.id);
end $$;

create function public.ai_start_run(p_user uuid,p_conversation uuid,p_request uuid,p_model text,p_message text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.ai_runs; e jsonb; c public.ai_conversations;
begin
  e:=public.ai_entitlements(p_user);
  select * into c from public.ai_conversations where id=p_conversation and user_id=p_user and deleted_at is null for update;
  if not found or not exists(select 1 from public.household_members where household_id=c.household_id and user_id=p_user) then raise exception 'NOT_FOUND'; end if;
  select * into r from public.ai_runs where user_id=p_user and request_id=p_request;
  if found then
    if r.conversation_id<>p_conversation or r.model<>p_model then raise exception 'REQUEST_CONFLICT'; end if;
    return jsonb_build_object('run',to_jsonb(r),'created',false);
  end if;
  if p_model not in ('gpt-5.6-luna','gpt-5.6-terra','gpt-5.6-sol','gpt-6-astra') or (e->>'tier'='base' and p_model<>'gpt-5.6-luna') then raise exception 'PLAN_MODEL_DENIED'; end if;
  if exists(select 1 from public.ai_runs where user_id=p_user and state in ('pending','running','uncertain')) then raise exception 'RUN_IN_PROGRESS'; end if;
  if (select count(*) from public.ai_runs where user_id=p_user and created_at>now()-interval '1 minute')>=6 then raise exception 'RATE_LIMIT'; end if;
  if octet_length(p_message) not between 1 and 16000 then raise exception 'INVALID_REQUEST'; end if;
  insert into public.ai_runs(id,user_id,conversation_id,request_id,model) values(gen_random_uuid(),p_user,p_conversation,p_request,p_model) returning * into r;
  insert into public.ai_messages(conversation_id,run_id,role,content) values(p_conversation,r.id,'user',p_message);
  if c.title='New conversation' then update public.ai_conversations set title=left(p_message,70) where id=c.id; end if;
  return jsonb_build_object('run',to_jsonb(r),'created',true);
end $$;

create function public.ai_reserve(p_user uuid,p_run uuid,p_step uuid,p_ordinal integer,p_amount bigint,p_wallet boolean,p_price jsonb,p_global_cap bigint) returns void
language plpgsql security definer set search_path='' as $$
declare e jsonb; r public.ai_runs; gs timestamptz; g public.ai_global_periods; inc bigint; needed bigint; take bigint; splits jsonb:='[]'; grantrow public.ai_grants;
begin
  -- Always global then account then run; settlement follows the same order.
  gs:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
  insert into public.ai_global_periods(starts) values(gs) on conflict do nothing;
  select * into g from public.ai_global_periods where starts=gs for update;
  e:=public.ai_entitlements(p_user);
  select * into r from public.ai_runs where id=p_run and user_id=p_user for update;
  if not found or r.state not in ('pending','running') or r.cancel_requested then raise exception 'RUN_CANCELLED'; end if;
  if not exists(select 1 from public.ai_conversations c join public.household_members m on m.household_id=c.household_id and m.user_id=p_user where c.id=r.conversation_id and c.deleted_at is null) then raise exception 'NOT_FOUND'; end if;
  if e->>'tier'='base' and r.model<>'gpt-5.6-luna' then raise exception 'PLAN_MODEL_DENIED'; end if;
  if exists(select 1 from public.ai_steps where id=p_step or (run_id=p_run and ordinal=p_ordinal)) then raise exception 'STEP_ALREADY_RESERVED'; end if;
  if p_amount<=0 or p_amount>1000000 or p_global_cap<=0 or p_global_cap>100000000000 then raise exception 'INVALID_BUDGET'; end if;
  if g.used+g.held+p_amount>p_global_cap then raise exception 'GLOBAL_LIMIT'; end if;
  inc:=least(p_amount,(e->>'weekly')::bigint,(e->>'monthly')::bigint); needed:=p_amount-inc;
  if needed>0 and not p_wallet then
    if (e->>'monthly')::bigint<(e->>'weekly')::bigint then raise exception 'MONTHLY_LIMIT'; else raise exception 'WEEKLY_LIMIT'; end if;
  end if;
  for grantrow in select * from public.ai_grants where user_id=p_user and not reversed and remaining>0 order by created_at,id for update loop
    exit when needed=0; take:=least(needed,grantrow.remaining); needed:=needed-take;
    update public.ai_grants set remaining=remaining-take where id=grantrow.id;
    splits:=splits||jsonb_build_array(jsonb_build_object('id',grantrow.id,'amount',take));
  end loop;
  if needed>0 then raise exception 'EXTRA_CREDITS_REQUIRED'; end if;
  update public.ai_periods set held=held+inc where id in ((e->>'weekId')::uuid,(e->>'monthId')::uuid);
  update public.ai_global_periods set held=held+p_amount where starts=gs;
  insert into public.ai_steps(id,run_id,ordinal,week_id,month_id,global_start,reserved,included,grants,price)
    values(p_step,p_run,p_ordinal,(e->>'weekId')::uuid,(e->>'monthId')::uuid,gs,p_amount,inc,splits,p_price);
  insert into public.ai_ledger(user_id,source,kind,amount) values(p_user,p_step::text||':reserve','reserve',p_amount);
  update public.ai_runs set state='running' where id=p_run;
end $$;

create function public.ai_settle(p_step uuid,p_actual bigint,p_usage jsonb,p_provider text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.ai_steps; u uuid; spent_inc bigint; wallet_cost bigint; part jsonb; paid bigint;
begin
  select * into s from public.ai_steps where id=p_step;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform 1 from public.ai_global_periods where starts=s.global_start for update;
  select user_id into u from public.ai_runs where id=s.run_id;
  perform 1 from public.ai_accounts where user_id=u for update;
  select * into s from public.ai_steps where id=p_step for update;
  if s.state='settled' then return; end if;
  if p_actual<0 or p_actual>s.reserved then raise exception 'USAGE_REQUIRES_REVIEW'; end if;
  spent_inc:=least(s.included,p_actual); wallet_cost:=p_actual-spent_inc;
  update public.ai_periods set held=held-s.included,used=used+spent_inc where id in (s.week_id,s.month_id);
  update public.ai_periods set held=held-s.included,used=used+spent_inc
    where id in (select target_id from public.ai_period_carries where source_id=s.month_id);
  for part in select value from jsonb_array_elements(s.grants) loop
    paid:=least(wallet_cost,(part->>'amount')::bigint); wallet_cost:=wallet_cost-paid;
    update public.ai_grants set remaining=remaining+case when reversed then 0 else (part->>'amount')::bigint-paid end where id=(part->>'id')::uuid;
  end loop;
  update public.ai_global_periods set held=held-s.reserved,used=used+p_actual where starts=s.global_start;
  update public.ai_steps set state='settled',actual=p_actual,usage=p_usage,provider_id=p_provider where id=p_step;
  insert into public.ai_ledger(user_id,source,kind,amount) values(u,p_step::text||':settle','settle',p_actual);
end $$;

create function public.ai_upload(p_user uuid,p_conversation uuid,p_name text,p_mime text,p_bytes integer,p_content text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform 1 from public.profiles where id=p_user for update;
  if not exists(select 1 from public.ai_conversations c join public.household_members m on m.household_id=c.household_id and m.user_id=p_user where c.id=p_conversation and c.user_id=p_user and c.deleted_at is null) then raise exception 'NOT_FOUND'; end if;
  if (select coalesce(sum(a.bytes),0) from public.ai_attachments a join public.ai_conversations c on c.id=a.conversation_id where c.user_id=p_user)+p_bytes>104857600 then raise exception 'ATTACHMENT_LIMIT'; end if;
  insert into public.ai_attachments(conversation_id,name,mime,bytes,content) values(p_conversation,p_name,p_mime,p_bytes,p_content) returning id into result;
  return result;
end $$;
-- Upload validation is performed by the gateway. Do not expose this RPC to browsers.

create function public.ai_delete_conversation(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.ai_can_read(p_id) then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from public.ai_runs where conversation_id=p_id and state in ('pending','running','uncertain')) then raise exception 'RUN_IN_PROGRESS'; end if;
  delete from public.ai_attachments where conversation_id=p_id;
  delete from public.ai_messages where conversation_id=p_id;
  delete from public.ai_proposals where conversation_id=p_id;
  update public.ai_conversations set deleted_at=now(),title='Deleted conversation' where id=p_id;
end $$;

alter table public.financial_profiles add column version bigint not null default 1;
create function public.bump_financial_version() returns trigger language plpgsql set search_path='' as $$ begin new.version:=old.version+1; return new; end $$;
create trigger financial_profile_version before update on public.financial_profiles for each row execute function public.bump_financial_version();
create function public.save_financial_profile_checked(p_household_id uuid,p_plan jsonb,p_expected_version bigint) returns public.financial_profiles
language plpgsql security definer set search_path='' as $$
declare v bigint; result public.financial_profiles;
begin
  perform 1 from public.household_members where household_id=p_household_id and user_id=auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select version into v from public.financial_profiles where household_id=p_household_id and user_id=auth.uid() for update;
  if coalesce(v,0)<>p_expected_version then raise exception 'PROFILE_CONFLICT'; end if;
  result:=public.save_financial_profile(p_household_id,p_plan); return result;
end $$;
create function public.ai_apply_proposal(p_id uuid) returns public.financial_profiles language plpgsql security definer set search_path='' as $$
declare p public.ai_proposals; h uuid; result public.financial_profiles;
begin
  select * into p from public.ai_proposals where id=p_id for update;
  if not found or not public.ai_can_read(p.conversation_id) then raise exception 'NOT_FOUND'; end if;
  select household_id into h from public.ai_conversations where id=p.conversation_id;
  if p.applied_at is not null then select * into result from public.financial_profiles where household_id=h and user_id=auth.uid(); return result; end if;
  if p.expires_at<=now() then raise exception 'PROPOSAL_EXPIRED'; end if;
  result:=public.save_financial_profile_checked(h,p.plan,p.expected_version);
  update public.ai_proposals set applied_at=now() where id=p_id; return result;
end $$;

-- Explicit grants counteract permissive Supabase default privileges.
revoke all on function public.ai_entitlements(uuid),public.ai_start_run(uuid,uuid,uuid,text,text),public.ai_reserve(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint),public.ai_settle(uuid,bigint,jsonb,text),public.ai_upload(uuid,uuid,text,text,integer,text),public.bump_financial_version(),public.ai_delete_conversation(uuid),public.save_financial_profile_checked(uuid,jsonb,bigint),public.ai_apply_proposal(uuid) from public,anon,authenticated;
grant execute on function public.ai_upload(uuid,uuid,text,text,integer,text) to service_role;
grant execute on function public.ai_entitlements(uuid),public.ai_start_run(uuid,uuid,uuid,text,text),public.ai_reserve(uuid,uuid,uuid,integer,bigint,boolean,jsonb,bigint),public.ai_settle(uuid,bigint,jsonb,text) to service_role;
grant execute on function public.ai_delete_conversation(uuid),public.save_financial_profile_checked(uuid,jsonb,bigint),public.ai_apply_proposal(uuid) to authenticated;
