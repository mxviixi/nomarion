-- Household Home. Writes are serialized per household, then validated/versioned.
create table public.home_settings (
 household_id uuid primary key references public.households(id) on delete cascade,
 timezone text not null, currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'), version integer not null default 1
);
create table public.home_items (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id) on delete cascade,
 kind text not null check(kind in ('thing','supply')), name text not null check(length(btrim(name)) between 1 and 200),
 location text not null default '' check(length(location)<=200), category text not null default '' check(length(category)<=100),
 notes text not null default '' check(length(notes)<=5000), model text not null default '' check(length(model)<=200),
 serial text not null default '' check(length(serial)<=200), purchased_on date, warranty_until date,
 product_url text not null default '' check(product_url = '' or (length(product_url)<=2000 and product_url ~ '^https?://')),
 unit text not null default 'each' check(length(btrim(unit)) between 1 and 40),
 balance numeric(14,3) not null default 0 check(balance>=0), minimum numeric(14,3) not null default 0 check(minimum>=0),
 target numeric(14,3) not null default 0 check(target>=minimum), lead_days integer not null default 0 check(lead_days between 0 and 3650),
 version integer not null default 1, archived_at timestamptz, created_by uuid not null, updated_at timestamptz not null default now(),
 unique(household_id,id)
);
create table public.home_plans (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id) on delete cascade,
 kind text not null check(kind in ('maintenance','restock','stocktake','replacement_review')),
 title text not null check(length(btrim(title)) between 1 and 200), item_id uuid,
 location text not null default '' check(length(location)<=200), instructions text not null default '' check(length(instructions)<=5000), assignee uuid,
 repeat_unit text not null default 'none' check(repeat_unit in ('none','days','weeks','months','years')),
 repeat_every integer not null default 1 check(repeat_every between 1 and 365),
 repeat_mode text not null default 'completion' check(repeat_mode in ('completion','fixed')), anchor date,
 quantity numeric(14,3) not null default 0 check(quantity>=0), paused boolean not null default false,
 archived_at timestamptz, version integer not null default 1, created_by uuid not null, updated_at timestamptz not null default now(),
 unique(household_id,id), foreign key(household_id,item_id) references public.home_items(household_id,id),
 check(repeat_unit='none' or anchor is not null), check(kind not in ('restock','stocktake') or item_id is not null)
);
create unique index home_one_restock on public.home_plans(household_id,item_id) where kind='restock' and archived_at is null;
create table public.home_plan_supplies (
 household_id uuid not null, plan_id uuid not null, item_id uuid not null, quantity numeric(14,3) not null check(quantity>0),
 primary key(plan_id,item_id), foreign key(household_id,plan_id) references public.home_plans(household_id,id) on delete cascade,
 foreign key(household_id,item_id) references public.home_items(household_id,id)
);
create table public.home_occurrences (
 id uuid primary key default gen_random_uuid(), household_id uuid not null, plan_id uuid not null, sequence integer not null,
 nominal_date date, due_date date, status text not null default 'open' check(status in ('open','completed','skipped')),
 version integer not null default 1, rule jsonb not null, unique(household_id,id), unique(plan_id,sequence),
 foreign key(household_id,plan_id) references public.home_plans(household_id,id) on delete cascade
);
create unique index home_one_open on public.home_occurrences(plan_id) where status='open';
create table public.home_events (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id) on delete cascade,
 occurrence_id uuid, plan_id uuid, item_id uuid, kind text not null, title text not null, performed_on date not null,
 note text not null default '' check(length(note)<=5000), cost numeric(14,2) check(cost>=0), currency text not null check(currency ~ '^[A-Z]{3}$'),
 actor_id uuid not null, created_at timestamptz not null default now(), missed integer not null default 0, correction_of uuid,
 unique(household_id,id), foreign key(household_id,occurrence_id) references public.home_occurrences(household_id,id),
 foreign key(household_id,plan_id) references public.home_plans(household_id,id) on delete cascade,
 foreign key(household_id,item_id) references public.home_items(household_id,id),
 foreign key(household_id,correction_of) references public.home_events(household_id,id) on delete cascade
);
create table public.home_stock_movements (
 id uuid primary key default gen_random_uuid(), household_id uuid not null, item_id uuid not null, event_id uuid not null,
 quantity numeric(14,3) not null, reason text not null, actor_id uuid not null, created_at timestamptz not null default now(),
 foreign key(household_id,item_id) references public.home_items(household_id,id), foreign key(household_id,event_id) references public.home_events(household_id,id) on delete cascade
);
create table public.home_mutation_receipts (
 household_id uuid not null references public.households(id) on delete cascade, actor_id uuid not null, request_id uuid not null,
 request jsonb not null, result jsonb not null, created_at timestamptz not null default now(), primary key(household_id,actor_id,request_id)
);
create index home_items_list on public.home_items(household_id,archived_at,name,id);
create index home_plans_list on public.home_plans(household_id,archived_at,id);
create index home_due on public.home_occurrences(household_id,status,due_date);
create index home_events_list on public.home_events(household_id,created_at desc);
create index home_movements_list on public.home_stock_movements(household_id,item_id,created_at desc);
do $$ declare t text; begin
 foreach t in array array['home_settings','home_items','home_plans','home_plan_supplies','home_occurrences','home_events','home_stock_movements','home_mutation_receipts'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy home_member_read on public.%I for select to authenticated using(public.is_household_member(household_id))',t);
 end loop;
end $$;

-- Anchored arithmetic clamps month ends without losing the original anchor.
create function public.home_add_date(d date, u text, n integer) returns date language sql immutable set search_path='' as $$
 select case u when 'days' then d+n when 'weeks' then d+7*n when 'months' then (d+make_interval(months=>n))::date when 'years' then (d+make_interval(years=>n))::date else null end
$$;
revoke all on function public.home_add_date(date,text,integer) from public,anon,authenticated;

create function public.mutate_home(p_household uuid,p_request uuid,p_operation text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 i public.home_items; p public.home_plans; o public.home_occurrences; e public.home_events; prior public.home_mutation_receipts;
 v_id uuid; v_event uuid; v_result jsonb; v_req jsonb := jsonb_build_object('operation',p_operation,'data',p_data);
 v_date date; v_today date; v_next date; v_base date; v_qty numeric; v_delta numeric; v_used jsonb; v_part jsonb;
 v_unit text; v_currency text; v_count integer; v_missed integer:=0; v_expected integer; v_archived boolean;
begin
 -- Same first lock as administration. This deliberately serializes small household writes.
 perform 1 from public.households where id=p_household for update;
 perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for key share;
 if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
 if p_request is null or p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>30000 then raise exception 'INVALID_INPUT'; end if;
 select * into prior from public.home_mutation_receipts where household_id=p_household and actor_id=auth.uid() and request_id=p_request;
 if found then
   if prior.request<>v_req then raise exception 'REQUEST_REUSED'; end if;
   return prior.result;
 end if;
 select (now() at time zone timezone)::date,currency into v_today,v_currency from public.home_settings where household_id=p_household;
 if p_operation<>'settings' and v_today is null then raise exception 'Confirm Home timezone first'; end if;
 v_date:=coalesce(nullif(p_data->>'performed_on','')::date,v_today);
 if v_date>v_today or v_date<'1900-01-01'::date then raise exception 'Enter a performed date between 1900 and today'; end if;
 v_expected:=(p_data->>'version')::integer;
 if p_operation='settings' then
   if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_data->>'timezone') then raise exception 'Invalid timezone'; end if;
   if coalesce((select version from public.home_settings where household_id=p_household),0) is distinct from v_expected then raise exception 'CONFLICT'; end if;
   insert into public.home_settings(household_id,timezone,currency) values(p_household,p_data->>'timezone',p_data->>'currency')
   on conflict(household_id) do update set timezone=excluded.timezone,currency=excluded.currency,version=public.home_settings.version+1;
   v_result:=jsonb_build_object('ok',true);
 elsif p_operation in ('item_save','item_archive') then
   v_id:=nullif(p_data->>'id','')::uuid;
   if v_id is not null then
     select * into i from public.home_items where id=v_id and household_id=p_household for update;
     if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
     if i.version is distinct from v_expected then raise exception 'CONFLICT'; end if;
   end if;
   if p_operation='item_archive' then
     if i.id is null then raise exception 'INVALID_INPUT'; end if;
     v_archived:=(p_data->>'archived')::boolean;
     if v_archived is null then raise exception 'INVALID_INPUT'; end if;
     if v_archived and exists(select 1 from public.home_plans q where q.household_id=p_household and q.archived_at is null and not q.paused and
       (q.item_id=i.id or exists(select 1 from public.home_plan_supplies s where s.plan_id=q.id and s.item_id=i.id))) then raise exception 'Pause or archive linked plans first'; end if;
     update public.home_items set archived_at=case when v_archived then now() end,version=version+1,updated_at=now() where id=i.id;
   else
     if i.id is not null and (i.kind is distinct from p_data->>'kind' or i.unit is distinct from p_data->>'unit') then raise exception 'Kind and counting unit cannot change'; end if;
     if i.archived_at is not null then raise exception 'Restore item before editing'; end if;
     if i.id is null then
       insert into public.home_items(household_id,kind,name,unit,created_by) values(p_household,p_data->>'kind',p_data->>'name',coalesce(p_data->>'unit','each'),auth.uid()) returning * into i;
       v_qty:=coalesce((p_data->>'balance')::numeric,0);
       if v_qty<0 or v_qty>99999999999 or (i.kind='thing' and v_qty<>0) then raise exception 'INVALID_INPUT'; end if;
       insert into public.home_events(household_id,item_id,kind,title,performed_on,currency,actor_id) values(p_household,i.id,'opening',i.name,v_date,v_currency,auth.uid()) returning id into v_event;
       insert into public.home_stock_movements(household_id,item_id,event_id,quantity,reason,actor_id) values(p_household,i.id,v_event,v_qty,'opening',auth.uid());
       update public.home_items set balance=v_qty where id=i.id;
     end if;
     update public.home_items set name=p_data->>'name', location=coalesce(p_data->>'location',''),category=coalesce(p_data->>'category',''),
       notes=coalesce(p_data->>'notes',''),model=coalesce(p_data->>'model',''),serial=coalesce(p_data->>'serial',''),
       purchased_on=nullif(p_data->>'purchased_on','')::date,warranty_until=nullif(p_data->>'warranty_until','')::date,
       product_url=coalesce(p_data->>'product_url',''),minimum=coalesce((p_data->>'minimum')::numeric,0),target=coalesce((p_data->>'target')::numeric,0),
       lead_days=coalesce((p_data->>'lead_days')::integer,0),version=version+1,updated_at=now() where id=i.id;
   end if;
   v_result:=jsonb_build_object('id',i.id);
 elsif p_operation in ('plan_save','plan_state','reschedule') then
   v_id:=nullif(p_data->>'id','')::uuid;
   if v_id is not null then
     select * into p from public.home_plans where id=v_id and household_id=p_household for update;
     if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
     if p.version is distinct from v_expected then raise exception 'CONFLICT'; end if;
   end if;
   if p_operation='plan_state' then
     if p.id is null then raise exception 'INVALID_INPUT'; end if;
     if not coalesce((p_data->>'paused')::boolean,false) and not coalesce((p_data->>'archived')::boolean,false) and exists(
       select 1 from public.home_items x where x.household_id=p_household and x.archived_at is not null and
       (x.id=p.item_id or exists(select 1 from public.home_plan_supplies s where s.plan_id=p.id and s.item_id=x.id))) then raise exception 'Restore linked items first'; end if;
     update public.home_plans set paused=coalesce((p_data->>'paused')::boolean,false),archived_at=case when (p_data->>'archived')::boolean then now() end,version=version+1,updated_at=now() where id=p.id;
   elsif p_operation='reschedule' then
     select * into o from public.home_occurrences where plan_id=p.id and status='open';
     if o.id is null or o.version is distinct from (p_data->>'occurrence_version')::integer then raise exception 'CONFLICT'; end if;
     update public.home_occurrences set due_date=nullif(p_data->>'due_date','')::date,version=version+1 where id=o.id;
   else
     if p.archived_at is not null then raise exception 'Restore plan before editing'; end if;
     if nullif(p_data->>'item_id','') is not null then
       select * into i from public.home_items where id=(p_data->>'item_id')::uuid and household_id=p_household and archived_at is null;
       if not found then raise exception 'Invalid linked item'; end if;
     end if;
     if p_data->>'kind' in ('restock','stocktake') and (i.id is null or i.kind<>'supply') then raise exception 'Choose a supply'; end if;
     if p_data->>'kind'='restock' and (coalesce((p_data->>'quantity')::numeric,0)<=0 or p_data->>'repeat_unit'<>'none') then raise exception 'Restock needs a positive quantity and a one-off schedule'; end if;
     if nullif(p_data->>'assignee','') is not null and not exists(select 1 from public.household_members where household_id=p_household and user_id=(p_data->>'assignee')::uuid) then raise exception 'Invalid assignee'; end if;
     if p.id is null then
       insert into public.home_plans(household_id,kind,title,item_id,created_by) values(p_household,p_data->>'kind',p_data->>'title',i.id,auth.uid()) returning * into p;
     end if;
     update public.home_plans set kind=p_data->>'kind',title=p_data->>'title',item_id=i.id,location=coalesce(p_data->>'location',''),instructions=coalesce(p_data->>'instructions',''),
       assignee=nullif(p_data->>'assignee','')::uuid,repeat_unit=p_data->>'repeat_unit',repeat_every=(p_data->>'repeat_every')::integer,repeat_mode=p_data->>'repeat_mode',
       anchor=nullif(p_data->>'due_date','')::date,quantity=coalesce((p_data->>'quantity')::numeric,0),version=version+1,updated_at=now() where id=p.id returning * into p;
     v_used:=coalesce(p_data->'supplies','[]'::jsonb);
     if jsonb_typeof(v_used)<>'array' or jsonb_array_length(v_used)>30 or (p.kind<>'maintenance' and jsonb_array_length(v_used)>0) then raise exception 'Invalid supplies'; end if;
     delete from public.home_plan_supplies where plan_id=p.id;
     for v_part in select value from jsonb_array_elements(v_used) loop
       if not exists(select 1 from public.home_items where id=(v_part->>'item_id')::uuid and household_id=p_household and kind='supply' and archived_at is null) then raise exception 'Invalid supply'; end if;
       insert into public.home_plan_supplies(household_id,plan_id,item_id,quantity) values(p_household,p.id,(v_part->>'item_id')::uuid,(v_part->>'quantity')::numeric);
     end loop;
     select * into o from public.home_occurrences where plan_id=p.id and status='open';
     if o.id is null then
       insert into public.home_occurrences(household_id,plan_id,sequence,nominal_date,due_date,rule)
       select p_household,p.id,coalesce(max(sequence),0)+1,p.anchor,p.anchor,to_jsonb(p) from public.home_occurrences where plan_id=p.id;
     else
       update public.home_occurrences set nominal_date=p.anchor,due_date=p.anchor,rule=to_jsonb(p),version=version+1 where id=o.id;
     end if;
   end if;
   v_result:=jsonb_build_object('id',p.id);
 elsif p_operation in ('stock','complete','skip','correct') then
   if p_operation in ('complete','skip') then
     select * into o from public.home_occurrences where id=(p_data->>'id')::uuid and household_id=p_household for update;
     if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
     select * into p from public.home_plans where id=o.plan_id;
     if o.status<>'open' or o.version is distinct from v_expected or p.version is distinct from (p_data->>'plan_version')::integer then raise exception 'CONFLICT'; end if;
     if p.paused or p.archived_at is not null then raise exception 'Resume plan before completing'; end if;
     if p_operation='skip' and length(btrim(coalesce(p_data->>'note','')))=0 then raise exception 'Add a reason for skipping'; end if;
     if p.item_id is not null then select * into i from public.home_items where id=p.item_id and archived_at is null; if not found then raise exception 'Restore linked item first'; end if; end if;
   elsif p_operation='stock' then
     select * into i from public.home_items where id=(p_data->>'id')::uuid and household_id=p_household and archived_at is null for update;
     if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
     if i.kind<>'supply' then raise exception 'Choose a supply'; end if;
     if i.version is distinct from v_expected then raise exception 'CONFLICT'; end if;
   else
     select * into e from public.home_events where id=(p_data->>'id')::uuid and household_id=p_household;
     if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
     if length(btrim(coalesce(p_data->>'note','')))=0 then raise exception 'Explain the correction'; end if;
   end if;
   insert into public.home_events(household_id,occurrence_id,plan_id,item_id,kind,title,performed_on,note,cost,currency,actor_id,correction_of)
   values(p_household,o.id,coalesce(p.id,e.plan_id),i.id,case when p_operation='stock' then p_data->>'reason' else p_operation end,coalesce(p.title,i.name,e.title),v_date,coalesce(p_data->>'note',''),
     nullif(p_data->>'cost','')::numeric,coalesce(p_data->>'currency',v_currency),auth.uid(),case when p_operation='correct' then e.id end) returning id into v_event;
   if p_operation='stock' or (p_operation='complete' and p.kind in ('restock','stocktake')) then
     v_qty:=(p_data->>'quantity')::numeric;
     if v_qty is null or v_qty<0 or v_qty>99999999999 then raise exception 'Invalid quantity'; end if;
     if p_operation='stock' and coalesce(p_data->>'reason','') not in ('receipt','count','use') then raise exception 'Invalid stock action'; end if;
     if (p.kind='stocktake') and i.version is distinct from (p_data->>'item_version')::integer then raise exception 'CONFLICT'; end if;
     v_delta:=case when p.kind='stocktake' or p_data->>'reason'='count' then v_qty-i.balance when p_data->>'reason'='use' then -v_qty else v_qty end;
     if i.balance+v_delta<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
     update public.home_items set balance=balance+v_delta,version=version+1,updated_at=now() where id=i.id;
     insert into public.home_stock_movements(household_id,item_id,event_id,quantity,reason,actor_id) values(p_household,i.id,v_event,v_delta,coalesce(p.kind,p_data->>'reason'),auth.uid());
     if p.kind='restock' then
       if v_qty<=0 then raise exception 'Enter quantity received'; end if;
       update public.home_plans set quantity=greatest(0,quantity-v_qty),version=version+1 where id=p.id returning * into p;
     end if;
   elsif p_operation='complete' or p_operation='correct' then
     v_used:=coalesce(p_data->'supplies','[]'::jsonb);
     if jsonb_typeof(v_used)<>'array' or jsonb_array_length(v_used)>30 then raise exception 'Invalid supplies'; end if;
     if (select count(*) from jsonb_array_elements(v_used))<>(select count(distinct value->>'item_id') from jsonb_array_elements(v_used)) then raise exception 'Duplicate supplies'; end if;
     for v_part in select value from jsonb_array_elements(v_used) order by value->>'item_id' loop
       select * into i from public.home_items where id=(v_part->>'item_id')::uuid and household_id=p_household and kind='supply' and archived_at is null for update;
       if not found then raise exception 'Invalid supply'; end if;
       v_qty:=(v_part->>'quantity')::numeric;
       if v_qty is null or abs(v_qty)>99999999999 or (p_operation='complete' and v_qty<0) then raise exception 'Invalid usage'; end if;
       if p_operation='correct' and i.version is distinct from (v_part->>'version')::integer then raise exception 'CONFLICT'; end if;
       v_delta:=case when p_operation='correct' then v_qty else -v_qty end;
       if i.balance+v_delta<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
       update public.home_items set balance=balance+v_delta,version=version+1,updated_at=now() where id=i.id;
       insert into public.home_stock_movements(household_id,item_id,event_id,quantity,reason,actor_id) values(p_household,i.id,v_event,v_delta,p_operation,auth.uid());
     end loop;
   end if;
   if o.id is not null and not (p.kind='restock' and p.quantity>0 and p_operation='complete') then
     update public.home_occurrences set status=case when p_operation='skip' then 'skipped' else 'completed' end,version=version+1 where id=o.id;
     if p.repeat_unit<>'none' then
       if p.repeat_mode='completion' then
         v_base:=case when p_operation='skip' then o.nominal_date else v_date end;
         v_next:=public.home_add_date(v_base,p.repeat_unit,p.repeat_every);
       else
         v_count:=1;
         v_base:=greatest(v_date,o.nominal_date);
         loop
           v_next:=public.home_add_date(p.anchor,p.repeat_unit,p.repeat_every*v_count);
           exit when v_next>v_base;
           if v_next>o.nominal_date then v_missed:=v_missed+1; end if;
           v_count:=v_count+1;
           if v_count>100000 then raise exception 'Schedule range too large'; end if;
         end loop;
       end if;
       insert into public.home_occurrences(household_id,plan_id,sequence,nominal_date,due_date,rule) values(p_household,p.id,o.sequence+1,v_next,v_next,to_jsonb(p));
       update public.home_events set missed=v_missed where id=v_event;
     elsif p.kind='restock' then update public.home_plans set archived_at=now(),version=version+1 where id=p.id;
     end if;
   elsif o.id is not null then update public.home_occurrences set version=version+1 where id=o.id;
   end if;
   v_result:=jsonb_build_object('id',v_event,'next_date',v_next);
 else raise exception 'INVALID_OPERATION';
 end if;
 insert into public.home_mutation_receipts(household_id,actor_id,request_id,request,result) values(p_household,auth.uid(),p_request,v_req,v_result);
 return v_result;
end $$;
revoke all on function public.mutate_home(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_home(uuid,uuid,text,jsonb) to authenticated;
do $$ declare t text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
 foreach t in array array['home_items','home_plans','home_occurrences','home_events','home_settings'] loop
 execute format('alter publication supabase_realtime add table public.%I',t);
 end loop;
 end if;
end $$;
