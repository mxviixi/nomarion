-- One versioned series per row. No generated payments or profile mutations.
create function public.valid_recurring_transaction(d jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  begins date;
  finishes date;
  first_due date;
  cadence jsonb := d->'interval';
begin
  if jsonb_typeof(d) is distinct from 'object'
    or not (d ?& array['name','kind','category','cents','interval','start','paused'])
    or (d - array['name','kind','category','cents','interval','start','end','paused']) <> '{}'
    or jsonb_typeof(d->'name') is distinct from 'string'
    or char_length(d->>'name') not between 1 and 80
    or d->>'name' !~ '[^[:space:]]' or d->>'name' ~ '[[:cntrl:]]'
    or jsonb_typeof(d->'kind') is distinct from 'string' or d->>'kind' not in ('Income','Expense')
    or jsonb_typeof(d->'category') is distinct from 'string'
    or d->>'category' not in ('Housing','Paycheck','Subscriptions','Utilities','Insurance',
      'Transport','Health','Food','Savings','Debt','Freelance','Other')
    or jsonb_typeof(d->'paused') is distinct from 'boolean'
    or jsonb_typeof(d->'cents') is distinct from 'number'
    or d->>'cents' !~ '^[1-9][0-9]{0,9}$'
    or jsonb_typeof(cadence) is distinct from 'object'
    or jsonb_typeof(d->'start') is distinct from 'string'
    or d->>'start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or (d ? 'end' and (jsonb_typeof(d->'end') is distinct from 'string'
      or d->>'end' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
  then return false; end if;

  begins := (d->>'start')::date;
  finishes := coalesce((d->>'end')::date, date '2200-12-31');
  if begins < date '1900-01-01' or finishes > date '2200-12-31' or finishes < begins
    then return false; end if;
  if cadence = '{"unit":"twiceMonthly"}'::jsonb then
    first_due := case
      when extract(day from begins) = 1 then begins
      when extract(day from begins) <= 15 then date_trunc('month',begins::timestamp)::date + 14
      else (date_trunc('month',begins::timestamp) + interval '1 month')::date end;
    return first_due <= finishes;
  end if;
  return coalesce((cadence - array['unit','every']) = '{}'
    and cadence->>'unit' in ('days','weeks','months','years')
    and jsonb_typeof(cadence->'every') = 'number'
    and cadence->>'every' ~ '^[1-9][0-9]{0,2}$', false);
exception when datetime_field_overflow or invalid_datetime_format then
  return false;
end $$;

create table public.recurring_transactions (
  household_id uuid not null,
  user_id uuid not null,
  id uuid not null,
  version integer not null default 1 check (version > 0),
  -- Delete erases the financial payload. Keep the key to prevent a delayed
  -- create retry from recreating a deleted schedule.
  details jsonb check (details is null or public.valid_recurring_transaction(details)),
  primary key (household_id, id),
  foreign key (household_id,user_id) references public.household_members(household_id,user_id) on delete cascade
);
create index recurring_transactions_owner on public.recurring_transactions(household_id,user_id);
alter table public.recurring_transactions enable row level security;
create policy "read household schedules" on public.recurring_transactions
  for select to authenticated using (details is not null and public.is_household_member(household_id));
revoke all on public.recurring_transactions from public, anon, authenticated;
grant select on public.recurring_transactions to authenticated;

-- One scoped response, including only the two saved plan figures used for
-- comparison. A removed member gets an access error, not an empty budget.
create function public.recurring_finance_snapshot(p_household_id uuid, p_actor_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor_id
     or not public.is_household_member(p_household_id) then
    raise exception 'Household membership required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'householdId',p_household_id, 'viewerId',auth.uid(),
    'members',(select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.display_name,
      'income',f.plan->'income','spending',f.plan->'spending') order by m.user_id)
      from public.household_members m join public.profiles p on p.id=m.user_id
      left join public.financial_profiles f using(household_id,user_id)
      where m.household_id=p_household_id),
    'items',coalesce((select jsonb_agg(t.details || jsonb_build_object(
      'id',t.id,'ownerId',t.user_id,'version',t.version) order by t.id)
      from public.recurring_transactions t where t.household_id=p_household_id
      and t.details is not null),'[]'::jsonb)
  );
end $$;

create function public.change_recurring_transaction(
  p_household_id uuid, p_actor_id uuid, p_id uuid, p_expected_version integer,
  p_delete boolean, p_details jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prior public.recurring_transactions;
begin
  if actor is null or actor is distinct from p_actor_id then
    raise exception 'Account changed' using errcode = '42501';
  end if;
  perform 1 from public.household_members where household_id=p_household_id and user_id=actor for key share;
  if not found then raise exception 'Household membership required' using errcode = '42501'; end if;
  if p_id is null or p_expected_version is null or p_expected_version < 0 or p_delete is null
    or (p_delete and (p_details is not null or p_expected_version=0))
    or (not p_delete and not public.valid_recurring_transaction(p_details))
  then raise exception 'Invalid recurring transaction' using errcode = '22023'; end if;

  if p_expected_version=0 then
    insert into public.recurring_transactions(household_id,user_id,id,details)
      values(p_household_id,actor,p_id,p_details)
      on conflict (household_id,id) do nothing;
  else
    update public.recurring_transactions set details=p_details,version=version+1
      where household_id=p_household_id and user_id=actor and id=p_id
      and version=p_expected_version and details is not null;
  end if;
  if not found then
    -- A response may have been lost. Only an exact replay of the last change
    -- can succeed, and never for another owner.
    select * into prior from public.recurring_transactions
      where household_id=p_household_id and user_id=actor and id=p_id for update;
    if not found or prior.version-1 <> p_expected_version or prior.details is distinct from p_details
      then raise exception 'SCHEDULE_CONFLICT' using errcode = 'PT409'; end if;
  end if;
  return public.recurring_finance_snapshot(p_household_id,actor);
end $$;

revoke all on function public.valid_recurring_transaction(jsonb),
  public.recurring_finance_snapshot(uuid,uuid),
  public.change_recurring_transaction(uuid,uuid,uuid,integer,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.recurring_finance_snapshot(uuid,uuid),
  public.change_recurring_transaction(uuid,uuid,uuid,integer,boolean,jsonb) to authenticated;
