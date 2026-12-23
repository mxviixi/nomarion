-- Durable individual-first coordination state for Inbox, Today preferences,
-- in-app reminders, and reusable routines. Source modules remain authoritative;
-- these rows contain references only and never copy source titles.

create table public.life_inbox_items (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  visibility text not null check (visibility in ('personal','household')),
  title text not null check (length(btrim(title)) between 1 and 160),
  details text not null default '' check (length(details) <= 5000),
  scheduled_date date check (scheduled_date between '1900-01-01' and '2200-12-31'),
  scheduled_time time,
  timezone text not null,
  estimated_minutes integer check (estimated_minutes between 1 and 1440),
  assignee_id uuid,
  state text not null default 'open' check (state in ('open','waiting','complete','discarded')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  check (scheduled_time is null or scheduled_date is not null),
  check (visibility = 'household' or assignee_id is null or assignee_id = owner_id)
);

create table public.life_item_preferences (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('home','fitness','travel','inbox','routine')),
  source_id text not null check (length(source_id) between 1 and 200),
  pinned_date date check (pinned_date between '1900-01-01' and '2200-12-31'),
  estimated_minutes integer check (estimated_minutes between 1 and 1440),
  defer_until date check (defer_until between '1900-01-01' and '2200-12-31'),
  waiting boolean not null default false,
  discarded boolean not null default false,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  unique(owner_id,household_id,source,source_id),
  check (not (waiting and discarded))
);

create table public.life_reminders (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('home','fitness','travel','inbox','routine')),
  source_id text not null check (length(source_id) between 1 and 200),
  due_at timestamptz not null,
  timezone text not null,
  state text not null default 'scheduled' check (state in ('scheduled','due','cleared')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  unique(owner_id,household_id,source,source_id)
);

create table public.life_routines (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  visibility text not null check (visibility in ('personal','household')),
  title text not null check (length(btrim(title)) between 1 and 160),
  timezone text not null,
  estimated_minutes integer check (estimated_minutes between 1 and 1440),
  recurrence jsonb not null,
  steps jsonb not null,
  version integer not null default 1 check (version > 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade
);

create table public.life_routine_runs (
  id uuid primary key,
  routine_id uuid not null references public.life_routines(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  local_date date not null check (local_date between '1900-01-01' and '2200-12-31'),
  timezone text not null,
  steps jsonb not null,
  state text not null default 'open' check (state in ('open','deferred','complete')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  unique(routine_id,local_date)
);

create table public.life_request_receipts (
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  operation text not null,
  request jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (household_id,owner_id) references public.household_members(household_id,user_id) on delete cascade,
  primary key(owner_id,request_id)
);

create index life_inbox_list on public.life_inbox_items(household_id,owner_id,state,scheduled_date);
create index life_preferences_list on public.life_item_preferences(owner_id,household_id,source);
create index life_reminders_due on public.life_reminders(owner_id,state,due_at);
create index life_routines_list on public.life_routines(household_id,owner_id,archived_at);
create index life_routine_runs_date on public.life_routine_runs(household_id,local_date,state);

create function public.life_source_accessible(p_household uuid,p_source text,p_source_id text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_uuid uuid; v_trip uuid;
begin
  if auth.uid() is null or not exists(
    select 1 from public.household_members
    where household_id=p_household and user_id=auth.uid()
  ) then return false; end if;
  if p_source not in ('home','fitness','travel','inbox','routine') or p_source_id is null or length(p_source_id) not between 1 and 200 then return false; end if;
  if p_source in ('home','fitness','inbox','routine') then
    if p_source_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' then return false; end if;
    v_uuid:=p_source_id::uuid;
  end if;
  if p_source='home' then
    return exists(select 1 from public.home_occurrences where id=v_uuid and household_id=p_household and status='open');
  elsif p_source='fitness' then
    return exists(select 1 from public.fitness_entries where id=v_uuid and household_id=p_household and owner_id=auth.uid() and kind='plan');
  elsif p_source='travel' then
    if position(':' in p_source_id)<>37 or length(p_source_id)<38 or split_part(p_source_id,':',1) !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' then return false; end if;
    v_trip:=split_part(p_source_id,':',1)::uuid;
    return exists(
      select 1 from public.travel_trips t where t.id=v_trip and t.household_id=p_household
      and (t.owner_id=auth.uid() or (t.shared and auth.uid()=any(t.participant_ids)))
      and exists(select 1 from jsonb_array_elements(t.itinerary) item where item->>'id'=substring(p_source_id from 38))
    );
  elsif p_source='inbox' then
    return exists(
      select 1 from public.life_inbox_items i where i.id=v_uuid and i.household_id=p_household
      and i.state not in ('complete','discarded') and (i.owner_id=auth.uid() or i.visibility='household')
    );
  else
    return exists(
      select 1 from public.life_routine_runs rr join public.life_routines r on r.id=rr.routine_id
      where rr.id=v_uuid and rr.household_id=p_household and rr.state<>'complete'
      and (r.owner_id=auth.uid() or r.visibility='household')
    );
  end if;
end $$;

create function public.life_recovery_allowed(p_source text,p_action text)
returns boolean language sql immutable set search_path='' as $$
  select case p_source
    when 'home' then p_action in ('keep-today','reschedule','waiting','discard')
    when 'inbox' then p_action in ('keep-today','reschedule','waiting','discard')
    when 'routine' then p_action in ('keep-today','reschedule','waiting')
    when 'fitness' then p_action in ('keep-today','waiting')
    when 'travel' then p_action in ('keep-today','waiting')
    else false end
$$;

revoke all on function public.life_source_accessible(uuid,text,text),public.life_recovery_allowed(text,text) from public,anon,authenticated;
grant execute on function public.life_source_accessible(uuid,text,text) to authenticated;

alter table public.life_inbox_items enable row level security;
alter table public.life_item_preferences enable row level security;
alter table public.life_reminders enable row level security;
alter table public.life_routines enable row level security;
alter table public.life_routine_runs enable row level security;
alter table public.life_request_receipts enable row level security;

revoke all on public.life_inbox_items,public.life_item_preferences,public.life_reminders,public.life_routines,public.life_routine_runs,public.life_request_receipts from public,anon,authenticated;
grant select on public.life_inbox_items,public.life_item_preferences,public.life_reminders,public.life_routines,public.life_routine_runs,public.life_request_receipts to authenticated;

create policy life_inbox_read on public.life_inbox_items for select to authenticated using(
  public.is_household_member(household_id) and (owner_id=auth.uid() or visibility='household')
);
create policy life_preference_read on public.life_item_preferences for select to authenticated using(
  owner_id=auth.uid() and public.life_source_accessible(household_id,source,source_id)
);
create policy life_reminder_read on public.life_reminders for select to authenticated using(
  owner_id=auth.uid() and public.life_source_accessible(household_id,source,source_id)
);
create policy life_routine_read on public.life_routines for select to authenticated using(
  public.is_household_member(household_id) and (owner_id=auth.uid() or visibility='household')
);
create policy life_routine_run_read on public.life_routine_runs for select to authenticated using(
  public.is_household_member(household_id) and exists(
    select 1 from public.life_routines r where r.id=routine_id and (r.owner_id=auth.uid() or r.visibility='household')
  )
);
create policy life_receipt_read on public.life_request_receipts for select to authenticated using(
  owner_id=auth.uid() and public.is_household_member(household_id)
);

create function public.mutate_life(p_household uuid,p_request uuid,p_operation text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid(); v_req jsonb:=jsonb_build_object('operation',p_operation,'data',p_data);
  v_prior public.life_request_receipts; v_result jsonb; v_id uuid; v_version integer;
  v_inbox public.life_inbox_items; v_pref public.life_item_preferences; v_reminder public.life_reminders;
  v_routine public.life_routines; v_run public.life_routine_runs;
  v_visibility text; v_timezone text; v_source text; v_source_id text; v_action text;
  v_title text; v_details text; v_date date; v_time time; v_due timestamptz; v_estimate integer; v_assignee uuid;
  v_recurrence jsonb; v_steps jsonb; v_step jsonb; v_step_id text; v_items jsonb; v_item jsonb; v_count integer:=0;
  v_expected integer; v_archived boolean; v_state text; v_completed boolean; v_days integer[]; v_dow integer;
begin
  if v_actor is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='42501'; end if;
  perform 1 from public.households where id=p_household for update;
  perform 1 from public.household_members where household_id=p_household and user_id=v_actor for key share;
  if not found then raise exception 'ACTIVE_MEMBERSHIP_REQUIRED' using errcode='42501'; end if;
  if p_request is null or p_operation is null or p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>100000 then raise exception 'INVALID_INPUT'; end if;
  select * into v_prior from public.life_request_receipts where owner_id=v_actor and request_id=p_request;
  if found then
    if v_prior.household_id<>p_household or v_prior.request<>v_req then raise exception 'REQUEST_REUSED'; end if;
    return v_prior.result;
  end if;

  if p_operation='inbox_save' then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer;
    v_title:=btrim(p_data->>'title'); v_details:=coalesce(p_data->>'details',''); v_visibility:=p_data->>'visibility';
    v_date:=nullif(p_data->>'date','')::date; v_time:=nullif(p_data->>'time','')::time; v_timezone:=p_data->>'timezone';
    v_estimate:=nullif(p_data->>'estimated_minutes','')::integer; v_assignee:=nullif(p_data->>'assignee_id','')::uuid;
    if v_id is null or v_expected is null or v_expected<0 or length(v_title) not between 1 and 160 or length(v_details)>5000
      or v_visibility not in ('personal','household') or (v_visibility='household' and coalesce((p_data->>'visibility_confirmed')::boolean,false) is not true)
      or not exists(select 1 from pg_catalog.pg_timezone_names where name=v_timezone)
      or v_date is not null and v_date not between '1900-01-01' and '2200-12-31'
      or v_time is not null and v_date is null or v_estimate is not null and v_estimate not between 1 and 1440
      then raise exception 'INVALID_INBOX'; end if;
    if v_assignee is not null and (v_visibility='personal' and v_assignee<>v_actor or not exists(
      select 1 from public.household_members where household_id=p_household and user_id=v_assignee
    )) then raise exception 'INVALID_ASSIGNEE'; end if;
    select * into v_inbox from public.life_inbox_items where id=v_id for update;
    if found then
      if v_inbox.owner_id<>v_actor or v_inbox.household_id<>p_household then raise exception 'INBOX_UNAVAILABLE' using errcode='42501'; end if;
      if v_inbox.version<>v_expected then raise exception 'CONFLICT'; end if;
      update public.life_inbox_items set visibility=v_visibility,title=v_title,details=v_details,scheduled_date=v_date,
        scheduled_time=v_time,timezone=v_timezone,estimated_minutes=v_estimate,assignee_id=v_assignee,version=version+1,updated_at=now()
        where id=v_id returning * into v_inbox;
    else
      if v_expected<>0 then raise exception 'CONFLICT'; end if;
      insert into public.life_inbox_items(id,household_id,owner_id,visibility,title,details,scheduled_date,scheduled_time,timezone,estimated_minutes,assignee_id)
        values(v_id,p_household,v_actor,v_visibility,v_title,v_details,v_date,v_time,v_timezone,v_estimate,v_assignee) returning * into v_inbox;
    end if;
    v_result:=to_jsonb(v_inbox);

  elsif p_operation='inbox_state' then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer; v_state:=p_data->>'state';
    select * into v_inbox from public.life_inbox_items where id=v_id for update;
    if not found or v_inbox.owner_id<>v_actor or v_inbox.household_id<>p_household then raise exception 'INBOX_UNAVAILABLE' using errcode='42501'; end if;
    if v_expected is null or v_inbox.version<>v_expected then raise exception 'CONFLICT'; end if;
    if v_state not in ('open','waiting','complete','discarded') then raise exception 'INVALID_INBOX_STATE'; end if;
    update public.life_inbox_items set state=v_state,version=version+1,updated_at=now() where id=v_id returning * into v_inbox;
    if v_state in ('complete','discarded') then update public.life_reminders set state='cleared',version=version+1,updated_at=now()
      where owner_id=v_actor and household_id=p_household and source='inbox' and source_id=v_id::text and state<>'cleared'; end if;
    v_result:=to_jsonb(v_inbox);

  elsif p_operation='preference_save' then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer; v_source:=p_data->>'source'; v_source_id:=p_data->>'source_id';
    if v_id is null or v_expected is null or v_expected<0 or not public.life_source_accessible(p_household,v_source,v_source_id) then raise exception 'SOURCE_UNAVAILABLE' using errcode='42501'; end if;
    v_date:=nullif(p_data->>'pinned_date','')::date; v_estimate:=nullif(p_data->>'estimated_minutes','')::integer;
    if v_date is not null and v_date not between '1900-01-01' and '2200-12-31' or v_estimate is not null and v_estimate not between 1 and 1440
      or nullif(p_data->>'defer_until','')::date is not null and nullif(p_data->>'defer_until','')::date not between '1900-01-01' and '2200-12-31'
      or coalesce((p_data->>'waiting')::boolean,false) and coalesce((p_data->>'discarded')::boolean,false) then raise exception 'INVALID_PREFERENCE'; end if;
    select * into v_pref from public.life_item_preferences where id=v_id for update;
    if found then
      if v_pref.owner_id<>v_actor or v_pref.household_id<>p_household or v_pref.source<>v_source or v_pref.source_id<>v_source_id then raise exception 'PREFERENCE_UNAVAILABLE' using errcode='42501'; end if;
      if v_pref.version<>v_expected then raise exception 'CONFLICT'; end if;
      update public.life_item_preferences set pinned_date=v_date,estimated_minutes=v_estimate,defer_until=nullif(p_data->>'defer_until','')::date,
        waiting=coalesce((p_data->>'waiting')::boolean,false),discarded=coalesce((p_data->>'discarded')::boolean,false),version=version+1,updated_at=now()
        where id=v_id returning * into v_pref;
    else
      if v_expected<>0 or exists(select 1 from public.life_item_preferences where owner_id=v_actor and household_id=p_household and source=v_source and source_id=v_source_id) then raise exception 'CONFLICT'; end if;
      insert into public.life_item_preferences(id,household_id,owner_id,source,source_id,pinned_date,estimated_minutes,defer_until,waiting,discarded)
        values(v_id,p_household,v_actor,v_source,v_source_id,v_date,v_estimate,nullif(p_data->>'defer_until','')::date,
          coalesce((p_data->>'waiting')::boolean,false),coalesce((p_data->>'discarded')::boolean,false)) returning * into v_pref;
    end if;
    v_result:=to_jsonb(v_pref);

  elsif p_operation='recovery' then
    v_action:=p_data->>'action'; v_items:=p_data->'items'; v_date:=nullif(p_data->>'today','')::date;
    if v_action not in ('keep-today','reschedule','waiting','discard') or jsonb_typeof(v_items)<>'array' or jsonb_array_length(v_items) not between 1 and 100
      or v_date is null or v_date not between '1900-01-01' and '2200-12-31'
      or v_action='reschedule' and (nullif(p_data->>'reschedule_date','')::date is null or nullif(p_data->>'reschedule_date','')::date not between '1900-01-01' and '2200-12-31')
      then raise exception 'INVALID_RECOVERY'; end if;
    if (select count(*)<>count(distinct (value->>'source')||':'||(value->>'source_id')) from jsonb_array_elements(v_items)) then raise exception 'DUPLICATE_SOURCE'; end if;
    for v_item in select value from jsonb_array_elements(v_items) loop
      v_source:=v_item->>'source'; v_source_id:=v_item->>'source_id'; v_expected:=nullif(v_item->>'version','')::integer;
      if v_expected is null or v_expected<0 then raise exception 'INVALID_RECOVERY'; end if;
      if not public.life_recovery_allowed(v_source,v_action) or not public.life_source_accessible(p_household,v_source,v_source_id) then raise exception 'SOURCE_UNAVAILABLE' using errcode='42501'; end if;
      select * into v_pref from public.life_item_preferences where owner_id=v_actor and household_id=p_household and source=v_source and source_id=v_source_id for update;
      if found then
        if v_pref.version<>v_expected then raise exception 'CONFLICT'; end if;
        update public.life_item_preferences set pinned_date=case when v_action='keep-today' then v_date end,
          defer_until=case when v_action='reschedule' then (p_data->>'reschedule_date')::date end,
          waiting=v_action='waiting',discarded=v_action='discard',version=version+1,updated_at=now() where id=v_pref.id;
      else
        if v_expected<>0 then raise exception 'CONFLICT'; end if;
        insert into public.life_item_preferences(id,household_id,owner_id,source,source_id,pinned_date,defer_until,waiting,discarded)
          values(gen_random_uuid(),p_household,v_actor,v_source,v_source_id,
            case when v_action='keep-today' then v_date end,
            case when v_action='reschedule' then (p_data->>'reschedule_date')::date end,
            v_action='waiting',v_action='discard');
      end if;
      v_count:=v_count+1;
    end loop;
    v_result:=jsonb_build_object('action',v_action,'affected',v_count);

  elsif p_operation in ('reminder_schedule','reminder_snooze','reminder_clear') then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer;
    if v_id is null or v_expected is null or v_expected<0 then raise exception 'INVALID_REMINDER'; end if;
    select * into v_reminder from public.life_reminders where id=v_id for update;
    if p_operation='reminder_schedule' then
      v_source:=p_data->>'source'; v_source_id:=p_data->>'source_id';
      if not public.life_source_accessible(p_household,v_source,v_source_id) then raise exception 'SOURCE_UNAVAILABLE' using errcode='42501'; end if;
      v_due:=(p_data->>'due_at')::timestamptz; v_timezone:=p_data->>'timezone';
      if v_due is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=v_timezone) then raise exception 'INVALID_REMINDER'; end if;
      if found then
        if v_reminder.owner_id<>v_actor or v_reminder.household_id<>p_household or v_reminder.source<>v_source or v_reminder.source_id<>v_source_id then raise exception 'REMINDER_UNAVAILABLE' using errcode='42501'; end if;
        if v_reminder.version<>v_expected then raise exception 'CONFLICT'; end if;
        update public.life_reminders set due_at=v_due,timezone=v_timezone,state=case when v_due<=now() then 'due' else 'scheduled' end,
          version=version+1,updated_at=now() where id=v_id returning * into v_reminder;
      else
        if v_expected<>0 or exists(select 1 from public.life_reminders where owner_id=v_actor and household_id=p_household and source=v_source and source_id=v_source_id) then raise exception 'CONFLICT'; end if;
        insert into public.life_reminders(id,household_id,owner_id,source,source_id,due_at,timezone,state)
          values(v_id,p_household,v_actor,v_source,v_source_id,v_due,v_timezone,case when v_due<=now() then 'due' else 'scheduled' end) returning * into v_reminder;
      end if;
    else
      if not found or v_reminder.owner_id<>v_actor or v_reminder.household_id<>p_household then raise exception 'REMINDER_UNAVAILABLE' using errcode='42501'; end if;
      if v_reminder.version<>v_expected then raise exception 'CONFLICT'; end if;
      if p_operation='reminder_snooze' then
        if not public.life_source_accessible(p_household,v_reminder.source,v_reminder.source_id) then raise exception 'SOURCE_UNAVAILABLE' using errcode='42501'; end if;
        v_due:=(p_data->>'due_at')::timestamptz; v_timezone:=p_data->>'timezone';
        if v_due is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=v_timezone) then raise exception 'INVALID_REMINDER'; end if;
        update public.life_reminders set due_at=v_due,timezone=v_timezone,state=case when v_due<=now() then 'due' else 'scheduled' end,
          version=version+1,updated_at=now() where id=v_id returning * into v_reminder;
      else
        update public.life_reminders set state='cleared',version=version+1,updated_at=now() where id=v_id returning * into v_reminder;
      end if;
    end if;
    v_result:=to_jsonb(v_reminder);

  elsif p_operation='routine_save' then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer; v_title:=btrim(p_data->>'title');
    v_visibility:=p_data->>'visibility'; v_timezone:=p_data->>'timezone'; v_estimate:=nullif(p_data->>'estimated_minutes','')::integer;
    v_recurrence:=p_data->'recurrence'; v_steps:=p_data->'steps'; v_archived:=coalesce((p_data->>'archived')::boolean,false);
    if v_id is null or v_expected is null or v_expected<0 or length(v_title) not between 1 and 160 or v_visibility not in ('personal','household')
      or v_visibility='household' and coalesce((p_data->>'visibility_confirmed')::boolean,false) is not true
      or not exists(select 1 from pg_catalog.pg_timezone_names where name=v_timezone) or v_estimate is not null and v_estimate not between 1 and 1440
      or jsonb_typeof(v_recurrence)<>'object' or v_recurrence->>'kind' not in ('daily','weekdays','weekly')
      or jsonb_typeof(v_steps)<>'array' or jsonb_array_length(v_steps) not between 1 and 30 then raise exception 'INVALID_ROUTINE'; end if;
    if v_recurrence->>'kind'='weekly' then
      if jsonb_typeof(v_recurrence->'days')<>'array' or jsonb_array_length(v_recurrence->'days') not between 1 and 7
        or exists(select 1 from jsonb_array_elements_text(v_recurrence->'days') d where d !~ '^[0-6]$')
        or (select count(*)<>count(distinct value) from jsonb_array_elements_text(v_recurrence->'days')) then raise exception 'INVALID_RECURRENCE'; end if;
    elsif v_recurrence ? 'days' then raise exception 'INVALID_RECURRENCE'; end if;
    for v_step in select value from jsonb_array_elements(v_steps) loop
      if jsonb_typeof(v_step)<>'object' or jsonb_typeof(v_step->'id')<>'string' or length(v_step->>'id') not between 1 and 100
        or jsonb_typeof(v_step->'title')<>'string' or length(btrim(v_step->>'title')) not between 1 and 160 then raise exception 'INVALID_ROUTINE_STEP'; end if;
    end loop;
    if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(v_steps)) then raise exception 'DUPLICATE_ROUTINE_STEP'; end if;
    select * into v_routine from public.life_routines where id=v_id for update;
    if found then
      if v_routine.owner_id<>v_actor or v_routine.household_id<>p_household then raise exception 'ROUTINE_UNAVAILABLE' using errcode='42501'; end if;
      if v_routine.version<>v_expected then raise exception 'CONFLICT'; end if;
      update public.life_routines set visibility=v_visibility,title=v_title,timezone=v_timezone,estimated_minutes=v_estimate,
        recurrence=v_recurrence,steps=v_steps,archived_at=case when v_archived then coalesce(archived_at,now()) end,
        version=version+1,updated_at=now() where id=v_id returning * into v_routine;
    else
      if v_expected<>0 or v_archived then raise exception 'CONFLICT'; end if;
      insert into public.life_routines(id,household_id,owner_id,visibility,title,timezone,estimated_minutes,recurrence,steps)
        values(v_id,p_household,v_actor,v_visibility,v_title,v_timezone,v_estimate,v_recurrence,v_steps) returning * into v_routine;
    end if;
    v_result:=to_jsonb(v_routine);

  elsif p_operation='routine_run_ensure' then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'routine_version')::integer; v_date:=nullif(p_data->>'local_date','')::date;
    select * into v_routine from public.life_routines where id=nullif(p_data->>'routine_id','')::uuid for update;
    if v_id is null or not found or v_routine.household_id<>p_household or v_routine.owner_id<>v_actor or v_routine.archived_at is not null then raise exception 'ROUTINE_UNAVAILABLE' using errcode='42501'; end if;
    if v_expected is null or v_routine.version<>v_expected or v_date is null or v_date not between '1900-01-01' and '2200-12-31' then raise exception 'CONFLICT'; end if;
    v_dow:=extract(dow from v_date)::integer;
    if v_routine.recurrence->>'kind'='weekdays' and v_dow in (0,6) or v_routine.recurrence->>'kind'='weekly' and not (v_routine.recurrence->'days' @> jsonb_build_array(v_dow)) then raise exception 'ROUTINE_NOT_SCHEDULED'; end if;
    select * into v_run from public.life_routine_runs where routine_id=v_routine.id and local_date=v_date for update;
    if not found then
      select jsonb_agg(value||jsonb_build_object('completed',false,'completed_at',null) order by ordinality) into v_steps
        from jsonb_array_elements(v_routine.steps) with ordinality;
      insert into public.life_routine_runs(id,routine_id,household_id,owner_id,local_date,timezone,steps)
        values(v_id,v_routine.id,p_household,v_actor,v_date,v_routine.timezone,v_steps) returning * into v_run;
    end if;
    v_result:=to_jsonb(v_run);

  elsif p_operation in ('routine_run_step','routine_run_state') then
    v_id:=nullif(p_data->>'id','')::uuid; v_expected:=(p_data->>'version')::integer;
    select * into v_run from public.life_routine_runs where id=v_id for update;
    if not found or v_run.owner_id<>v_actor or v_run.household_id<>p_household then raise exception 'ROUTINE_RUN_UNAVAILABLE' using errcode='42501'; end if;
    if v_expected is null or v_run.version<>v_expected then raise exception 'CONFLICT'; end if;
    if v_run.state='complete' then raise exception 'ROUTINE_ALREADY_COMPLETE'; end if;
    if p_operation='routine_run_step' then
      v_step_id:=p_data->>'step_id'; v_completed:=(p_data->>'completed')::boolean;
      if v_step_id is null or v_completed is null or not exists(select 1 from jsonb_array_elements(v_run.steps) where value->>'id'=v_step_id) then raise exception 'INVALID_ROUTINE_STEP'; end if;
      select jsonb_agg(case when value->>'id'=v_step_id then value||jsonb_build_object('completed',v_completed,'completed_at',case when v_completed then to_jsonb(now()) else 'null'::jsonb end) else value end order by ordinality)
        into v_steps from jsonb_array_elements(v_run.steps) with ordinality;
      update public.life_routine_runs set steps=v_steps,state=case when not exists(select 1 from jsonb_array_elements(v_steps) where not (value->>'completed')::boolean) then 'complete' else 'open' end,
        version=version+1,updated_at=now() where id=v_id returning * into v_run;
    else
      v_state:=p_data->>'state'; if v_state not in ('open','deferred','complete') then raise exception 'INVALID_ROUTINE_STATE'; end if;
      if v_state='complete' then select jsonb_agg(value||jsonb_build_object('completed',true,'completed_at',case when value->>'completed_at' is null then to_jsonb(now()) else value->'completed_at' end) order by ordinality)
        into v_steps from jsonb_array_elements(v_run.steps) with ordinality; else v_steps:=v_run.steps; end if;
      update public.life_routine_runs set steps=v_steps,state=v_state,version=version+1,updated_at=now() where id=v_id returning * into v_run;
    end if;
    if v_run.state='complete' then update public.life_reminders set state='cleared',version=version+1,updated_at=now()
      where owner_id=v_actor and household_id=p_household and source='routine' and source_id=v_id::text and state<>'cleared'; end if;
    v_result:=to_jsonb(v_run);
  else
    raise exception 'INVALID_OPERATION';
  end if;

  insert into public.life_request_receipts(household_id,owner_id,request_id,operation,request,result)
    values(p_household,v_actor,p_request,p_operation,v_req,v_result);
  return v_result;
end $$;

revoke all on function public.mutate_life(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_life(uuid,uuid,text,jsonb) to authenticated;

-- Membership loss deletes the departing owner's personal coordination rows via
-- foreign keys. Shared Inbox assignments to that person are cleared explicitly.
create function public.life_clear_departing_assignee() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.life_inbox_items set assignee_id=null,version=version+1,updated_at=now()
    where household_id=old.household_id and assignee_id=old.user_id and owner_id<>old.user_id;
  return old;
end $$;
revoke all on function public.life_clear_departing_assignee() from public,anon,authenticated;
create trigger life_member_departure after delete on public.household_members for each row execute function public.life_clear_departing_assignee();
