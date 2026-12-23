-- Private chat lifecycle, fixed categories, search/pagination and bounded cleanup.
alter table public.ai_conversations
  add column last_activity_at timestamptz,
  add column archived_at timestamptz,
  add column favorite boolean not null default false,
  add column category text not null default 'general',
  add column classification_source text not null default 'unclassified',
  add column classification_confidence numeric(4,3),
  add column classification_version text,
  add column classified_at timestamptz,
  add column category_locked boolean not null default false,
  add column legacy_grace_until timestamptz,
  add column expires_at timestamptz,
  add column content_deleted_at timestamptz,
  add constraint ai_category_fixed check(category in ('general','household','finance','home','health','fitness','travel','design','notes','account')),
  add constraint ai_classification_source_fixed check(classification_source in ('unclassified','automatic','manual')),
  add constraint ai_classification_confidence_range check(classification_confidence is null or classification_confidence between 0 and 1),
  add constraint ai_category_lock_source check(not category_locked or classification_source='manual');

update public.ai_conversations c set
  last_activity_at=coalesce((select max(m.created_at) from public.ai_messages m where m.conversation_id=c.id),c.created_at),
  legacy_grace_until=now()+interval '30 days',
  expires_at=greatest(coalesce((select max(m.created_at) from public.ai_messages m where m.conversation_id=c.id),c.created_at)+interval '90 days',now()+interval '30 days');
alter table public.ai_conversations alter column last_activity_at set not null;
alter table public.ai_conversations alter column last_activity_at set default now();

create index ai_conversations_active_order on public.ai_conversations(user_id,household_id,favorite desc,last_activity_at desc,id desc) where deleted_at is null and archived_at is null;
create index ai_conversations_archived_order on public.ai_conversations(user_id,household_id,favorite desc,last_activity_at desc,id desc) where deleted_at is null and archived_at is not null;
create index ai_conversations_category on public.ai_conversations(user_id,household_id,category,last_activity_at desc) where deleted_at is null;
create index ai_conversations_expiry on public.ai_conversations(expires_at,id) where deleted_at is null and archived_at is null and favorite=false;
create index ai_messages_conversation_page on public.ai_messages(conversation_id,created_at desc,id desc);
create index ai_messages_search on public.ai_messages(conversation_id,lower(content) text_pattern_ops);

create function public.ai_touch_conversation() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.ai_conversations set last_activity_at=new.created_at,
    expires_at=case when favorite or archived_at is not null then null else greatest(new.created_at+interval '90 days',coalesce(legacy_grace_until,'-infinity'::timestamptz)) end
  where id=new.conversation_id and (last_activity_at is null or last_activity_at<=new.created_at);
  return new;
end $$;
create trigger ai_message_touch after insert on public.ai_messages for each row execute function public.ai_touch_conversation();

create or replace function public.ai_start_run(p_user uuid,p_conversation uuid,p_request uuid,p_model text,p_message text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare policy public.ai_runtime_policy; c public.ai_conversations;
begin
 select * into c from public.ai_conversations where id=p_conversation and user_id=p_user and deleted_at is null for update;
 if not found or c.archived_at is not null or not exists(select 1 from public.household_members where household_id=c.household_id and user_id=p_user) then raise exception 'NOT_FOUND'; end if;
 select * into policy from public.ai_runtime_policy where singleton;
 if not found or not policy.enabled or policy.monthly_cap=0 then raise exception 'AI_NOT_CONFIGURED'; end if;
 if p_model is null or not(p_model=any(policy.allowed_models)) then raise exception 'PLAN_MODEL_DENIED'; end if;
 return public.ai_start_run_internal(p_user,p_conversation,p_request,p_model,p_message);
end $$;
revoke all on function public.ai_start_run(uuid,uuid,uuid,text,text) from public,anon,authenticated; grant execute on function public.ai_start_run(uuid,uuid,uuid,text,text) to service_role;

create function public.ai_conversation_summaries(p_household uuid,p_view text default 'active',p_query text default '',p_category text default null,p_favorite boolean default false,p_cursor_favorite boolean default null,p_cursor_activity timestamptz default null,p_cursor_id uuid default null,p_limit integer default 25)
returns table(id uuid,household_id uuid,title text,focus text,created_at timestamptz,last_activity_at timestamptz,archived_at timestamptz,favorite boolean,category text,classification_source text,classification_confidence numeric,category_locked boolean,expires_at timestamptz,matched_state text)
language sql stable security definer set search_path='' as $$
  select c.id,c.household_id,c.title,c.focus,c.created_at,c.last_activity_at,c.archived_at,c.favorite,c.category,c.classification_source,c.classification_confidence,c.category_locked,c.expires_at,
    case when c.archived_at is null then 'active' else 'archived' end
  from public.ai_conversations c
  where c.user_id=auth.uid() and c.household_id=p_household and c.deleted_at is null
    and exists(select 1 from public.household_members hm where hm.household_id=c.household_id and hm.user_id=auth.uid())
    and (case when nullif(trim(p_query),'') is not null then true when p_view='archived' then c.archived_at is not null else c.archived_at is null end)
    and (p_category is null or c.category=p_category) and (not p_favorite or c.favorite)
    and (nullif(trim(p_query),'') is null or lower(c.title) like '%'||lower(trim(p_query))||'%' or exists(select 1 from public.ai_messages m where m.conversation_id=c.id and lower(m.content) like '%'||lower(trim(p_query))||'%'))
    and (p_cursor_activity is null or (c.favorite,c.last_activity_at,c.id)<(p_cursor_favorite,p_cursor_activity,p_cursor_id))
  order by c.favorite desc,c.last_activity_at desc,c.id desc limit least(greatest(p_limit,1),50)
$$;

create function public.ai_conversation_messages(p_id uuid,p_cursor_at timestamptz default null,p_cursor_id uuid default null,p_limit integer default 30)
returns table(id uuid,role text,content text,created_at timestamptz,run_id uuid)
language sql stable security definer set search_path='' as $$
 select m.id,m.role,m.content,m.created_at,m.run_id from public.ai_messages m
 where m.conversation_id=p_id and public.ai_can_read(p_id)
   and (p_cursor_at is null or (m.created_at,m.id)<(p_cursor_at,p_cursor_id))
 order by m.created_at desc,m.id desc limit least(greatest(p_limit,1),50)
$$;

create function public.ai_mutate_conversation(p_id uuid,p_action text,p_category text default null) returns public.ai_conversations
language plpgsql security definer set search_path='' as $$
declare c public.ai_conversations;
begin
 select * into c from public.ai_conversations where id=p_id and user_id=auth.uid() and deleted_at is null for update;
 if not found or not exists(select 1 from public.household_members where household_id=c.household_id and user_id=auth.uid()) then raise exception 'NOT_FOUND'; end if;
 if exists(select 1 from public.ai_runs where conversation_id=p_id and state in ('pending','running','uncertain')) then raise exception 'RUN_IN_PROGRESS'; end if;
 if p_action='favorite' then update public.ai_conversations set favorite=not favorite,expires_at=case when not favorite then null when archived_at is null then greatest(last_activity_at+interval '90 days',coalesce(legacy_grace_until,'-infinity'::timestamptz)) end where id=p_id;
 elsif p_action='archive' then update public.ai_conversations set archived_at=now(),expires_at=null where id=p_id and archived_at is null;
 elsif p_action='restore' then update public.ai_conversations set archived_at=null,expires_at=case when favorite then null else greatest(last_activity_at+interval '90 days',coalesce(legacy_grace_until,'-infinity'::timestamptz)) end where id=p_id and archived_at is not null;
 elsif p_action='category' then
   if p_category is null or p_category not in ('general','household','finance','home','health','fitness','travel','design','notes','account') then raise exception 'INVALID_CATEGORY'; end if;
   update public.ai_conversations set category=p_category,classification_source='manual',classification_confidence=null,classification_version=null,classified_at=now(),category_locked=true where id=p_id;
 elsif p_action='automatic' then update public.ai_conversations set classification_source='unclassified',classification_confidence=null,classification_version=null,classified_at=null,category_locked=false where id=p_id;
 else raise exception 'INVALID_REQUEST'; end if;
 select * into c from public.ai_conversations where id=p_id; return c;
end $$;

create or replace function public.ai_delete_conversation(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.ai_conversations;
begin
 select * into c from public.ai_conversations where id=p_id and user_id=auth.uid() and deleted_at is null for update;
 if not found or not exists(select 1 from public.household_members where household_id=c.household_id and user_id=auth.uid()) then raise exception 'NOT_FOUND'; end if;
 if exists(select 1 from public.ai_runs where conversation_id=p_id and state in ('pending','running','uncertain')) then raise exception 'RUN_IN_PROGRESS'; end if;
 delete from public.ai_attachments where conversation_id=p_id; delete from public.ai_messages where conversation_id=p_id; delete from public.ai_proposals where conversation_id=p_id;
 update public.ai_conversations set deleted_at=now(),content_deleted_at=now(),title='Deleted conversation',focus='household',archived_at=null,favorite=false,category='general',classification_source='unclassified',classification_confidence=null,classification_version=null,classified_at=null,category_locked=false,expires_at=null where id=p_id;
end $$;

create table public.ai_classification_usage(id uuid primary key,conversation_id uuid not null references public.ai_conversations(id),global_start timestamptz not null references public.ai_global_periods(starts),reserved bigint not null check(reserved>0),actual bigint,state text not null default 'reserved' check(state in ('reserved','settled')),provider_id text,created_at timestamptz not null default now());
alter table public.ai_classification_usage enable row level security;
revoke all on public.ai_classification_usage from public,anon,authenticated;
grant all on public.ai_classification_usage to service_role;

create function public.ai_classification_reserve(p_id uuid,p_conversation uuid,p_amount bigint,p_global_cap bigint) returns boolean language plpgsql security definer set search_path='' as $$
declare gs timestamptz; cap bigint;
begin
 if p_amount<=0 or p_amount>100000 or p_global_cap<=0 then raise exception 'INVALID_BUDGET'; end if;
 if not exists(select 1 from public.ai_conversations c where c.id=p_conversation and c.deleted_at is null and c.archived_at is null and not c.category_locked) then return false; end if;
 select monthly_cap into cap from public.ai_runtime_policy where singleton and enabled; if cap is null then return false; end if;
 gs:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'; insert into public.ai_global_periods(starts) values(gs) on conflict do nothing;
 perform 1 from public.ai_global_periods where starts=gs for update;
 if (select used+held from public.ai_global_periods where starts=gs)+p_amount>least(cap,p_global_cap) then return false; end if;
 insert into public.ai_classification_usage(id,conversation_id,global_start,reserved) values(p_id,p_conversation,gs,p_amount);
 update public.ai_global_periods set held=held+p_amount where starts=gs; return true;
end $$;
create function public.ai_classification_settle(p_id uuid,p_actual bigint,p_provider text,p_category text,p_confidence numeric,p_version text) returns void language plpgsql security definer set search_path='' as $$
declare u public.ai_classification_usage; chosen text;
begin
 select * into u from public.ai_classification_usage where id=p_id for update; if not found or u.state='settled' then return; end if;
 if p_actual<0 or p_actual>u.reserved then raise exception 'USAGE_REQUIRES_REVIEW'; end if;
 perform 1 from public.ai_global_periods where starts=u.global_start for update;
 update public.ai_global_periods set held=held-u.reserved,used=used+p_actual where starts=u.global_start;
 update public.ai_classification_usage set state='settled',actual=p_actual,provider_id=p_provider where id=p_id;
 if p_version<>'failed' then
  chosen:=case when p_confidence>=0.70 and p_category in ('general','household','finance','home','health','fitness','travel','design','notes','account') then p_category else 'general' end;
  update public.ai_conversations set category=chosen,classification_source='automatic',classification_confidence=case when p_confidence between 0 and 1 then p_confidence end,classification_version=p_version,classified_at=now() where id=u.conversation_id and deleted_at is null and archived_at is null and not category_locked;
 end if;
end $$;

revoke all on function public.ai_conversation_summaries(uuid,text,text,text,boolean,boolean,timestamptz,uuid,integer),public.ai_conversation_messages(uuid,timestamptz,uuid,integer),public.ai_mutate_conversation(uuid,text,text),public.ai_touch_conversation() from public,anon,authenticated;
grant execute on function public.ai_conversation_summaries(uuid,text,text,text,boolean,boolean,timestamptz,uuid,integer),public.ai_conversation_messages(uuid,timestamptz,uuid,integer),public.ai_mutate_conversation(uuid,text,text),public.ai_delete_conversation(uuid) to authenticated;
revoke all on function public.ai_classification_reserve(uuid,uuid,bigint,bigint),public.ai_classification_settle(uuid,bigint,text,text,numeric,text) from public,anon,authenticated;
grant execute on function public.ai_classification_reserve(uuid,uuid,bigint,bigint),public.ai_classification_settle(uuid,bigint,text,text,numeric,text) to service_role;

create or replace function public.ai_maintenance() returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.ai_steps; n integer:=0; purged integer:=0; expired integer:=0; cid uuid;
begin
 for s in select st.* from public.ai_steps st join public.ai_runs r on r.id=st.run_id where st.state='reserved' and r.created_at<now()-interval '15 minutes' order by st.global_start,st.run_id,st.ordinal loop
  perform 1 from public.ai_global_periods where starts=s.global_start for update; perform 1 from public.ai_accounts where user_id=(select user_id from public.ai_runs where id=s.run_id) for update; select * into s from public.ai_steps where id=s.id for update; if s.state='settled' then continue; end if;
  perform public.ai_settle(s.id,0,jsonb_build_object('recovery','unknown_provider_outcome','global_upper_bound',s.reserved),null); update public.ai_global_periods set used=used+s.reserved where starts=s.global_start; insert into public.ai_operational_alerts(source,kind,amount) values(s.id::text,'UNKNOWN_PROVIDER_COST',s.reserved) on conflict do nothing; n:=n+1;
 end loop;
 update public.ai_global_periods g set held=g.held-u.amount,used=g.used+u.amount from (select global_start,sum(reserved) amount from public.ai_classification_usage where state='reserved' and created_at<now()-interval '15 minutes' group by global_start) u where g.starts=u.global_start;
 insert into public.ai_operational_alerts(source,kind,amount) select u.id::text,'UNKNOWN_CLASSIFICATION_COST',u.reserved from public.ai_classification_usage u where u.state='reserved' and u.created_at<now()-interval '15 minutes' on conflict do nothing;
 update public.ai_classification_usage set state='settled',actual=reserved where state='reserved' and created_at<now()-interval '15 minutes';
 update public.ai_runs set state=case when cancel_requested then 'cancelled' else 'failed' end,error='RUN_RECOVERED' where state in ('pending','running','uncertain') and created_at<now()-interval '15 minutes';
 update public.ai_conversations c set deleted_at=now(),content_deleted_at=now(),title='Deleted conversation',focus='household',archived_at=null,favorite=false,category='general',classification_source='unclassified',category_locked=false,expires_at=null where deleted_at is null and not exists(select 1 from public.household_members m where m.household_id=c.household_id and m.user_id=c.user_id) and not exists(select 1 from public.ai_runs r where r.conversation_id=c.id and r.state in ('pending','running','uncertain'));
 delete from public.ai_attachments a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null; get diagnostics purged=row_count; delete from public.ai_messages a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null; delete from public.ai_proposals a using public.ai_conversations c where a.conversation_id=c.id and c.deleted_at is not null;
 for cid in select c.id from public.ai_conversations c where c.deleted_at is null and c.archived_at is null and not c.favorite and c.expires_at<=now() and coalesce(c.legacy_grace_until,'-infinity'::timestamptz)<=now() and not exists(select 1 from public.ai_runs r where r.conversation_id=c.id and r.state in ('pending','running','uncertain')) order by c.expires_at,c.id for update skip locked limit 100 loop
  if exists(select 1 from public.ai_runs r where r.conversation_id=cid and r.state in ('pending','running','uncertain')) then continue; end if;
  delete from public.ai_attachments where conversation_id=cid; delete from public.ai_messages where conversation_id=cid; delete from public.ai_proposals where conversation_id=cid; update public.ai_conversations set deleted_at=now(),content_deleted_at=now(),title='Deleted conversation',focus='household',category='general',classification_source='unclassified',classification_confidence=null,classification_version=null,classified_at=null,category_locked=false,expires_at=null where id=cid; expired:=expired+1;
 end loop;
 delete from public.ai_attachments a where a.created_at<now()-interval '1 day' and not exists(select 1 from public.ai_messages m where m.conversation_id=a.conversation_id); delete from public.ai_proposals where expires_at<now()-interval '30 days';
 insert into public.ai_operational_alerts(source,kind,amount) select 'budget:'||g.starts::text,'MONTHLY_BUDGET_80_PERCENT',g.used+g.held from public.ai_global_periods g,public.ai_runtime_policy p where g.starts=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC' and g.used+g.held>=p.monthly_cap*0.8 on conflict do nothing;
 return jsonb_build_object('recovered',n,'purgedAttachments',purged,'expiredConversations',expired);
end $$;
revoke all on function public.ai_maintenance() from public,anon,authenticated; grant execute on function public.ai_maintenance() to service_role;
