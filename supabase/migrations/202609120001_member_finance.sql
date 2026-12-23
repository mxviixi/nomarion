-- Individual plans are shared within a household; mutations always target auth.uid().
create function public.valid_financial_plan(p_plan jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$ begin
  if jsonb_typeof(p_plan) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_plan)) <> 15 then return false; end if;
  if jsonb_typeof(p_plan->'age') is distinct from 'number' or not ((p_plan->>'age')::numeric between 18 and 85) then return false; end if;
  if jsonb_typeof(p_plan->'retirementAge') is distinct from 'number' or not ((p_plan->>'retirementAge')::numeric between 19 and 90) then return false; end if;
  if jsonb_typeof(p_plan->'income') is distinct from 'number' or not ((p_plan->>'income')::numeric between 0 and 1000000) then return false; end if;
  if jsonb_typeof(p_plan->'spending') is distinct from 'number' or not ((p_plan->>'spending')::numeric between 1 and 1000000) then return false; end if;
  if jsonb_typeof(p_plan->'cash') is distinct from 'number' or not ((p_plan->>'cash')::numeric between 0 and 100000000) then return false; end if;
  if jsonb_typeof(p_plan->'reserveMonths') is distinct from 'number' or not ((p_plan->>'reserveMonths')::numeric between 1 and 24) then return false; end if;
  if jsonb_typeof(p_plan->'investments') is distinct from 'number' or not ((p_plan->>'investments')::numeric between 0 and 100000000) then return false; end if;
  if jsonb_typeof(p_plan->'contribution') is distinct from 'number' or not ((p_plan->>'contribution')::numeric between 0 and 1000000) then return false; end if;
  if jsonb_typeof(p_plan->'retirementSpending') is distinct from 'number' or not ((p_plan->>'retirementSpending')::numeric between 1 and 10000000) then return false; end if;
  if jsonb_typeof(p_plan->'partTimeIncome') is distinct from 'number' or not ((p_plan->>'partTimeIncome')::numeric between 0 and 10000000) then return false; end if;
  if jsonb_typeof(p_plan->'leanSpending') is distinct from 'number' or not ((p_plan->>'leanSpending')::numeric between 1 and 10000000) then return false; end if;
  if jsonb_typeof(p_plan->'fatSpending') is distinct from 'number' or not ((p_plan->>'fatSpending')::numeric between 1 and 10000000) then return false; end if;
  if jsonb_typeof(p_plan->'returnRate') is distinct from 'number' or not ((p_plan->>'returnRate')::numeric between -10 and 15) then return false; end if;
  if jsonb_typeof(p_plan->'inflation') is distinct from 'number' or not ((p_plan->>'inflation')::numeric between 0 and 15) then return false; end if;
  if jsonb_typeof(p_plan->'withdrawalRate') is distinct from 'number' or not ((p_plan->>'withdrawalRate')::numeric between 1 and 10) then return false; end if;
  return (p_plan->>'age')::numeric = trunc((p_plan->>'age')::numeric)
    and (p_plan->>'retirementAge')::numeric = trunc((p_plan->>'retirementAge')::numeric)
    and (p_plan->>'retirementAge')::numeric > (p_plan->>'age')::numeric
    and (p_plan->>'leanSpending')::numeric <= (p_plan->>'retirementSpending')::numeric
    and (p_plan->>'fatSpending')::numeric >= (p_plan->>'retirementSpending')::numeric;
end $$;
revoke all on function public.valid_financial_plan(jsonb) from public, anon, authenticated;

create table public.financial_profiles (
  household_id uuid not null,
  user_id uuid not null,
  plan jsonb not null check (public.valid_financial_plan(plan)),
  updated_at timestamptz not null default now(),
  primary key (household_id, user_id),
  foreign key (household_id, user_id) references public.household_members(household_id, user_id) on delete cascade
);
alter table public.financial_profiles enable row level security;
create policy "household financial profile read" on public.financial_profiles for select to authenticated
  using (public.is_household_member(household_id));
revoke all on public.financial_profiles from public, anon, authenticated;
grant select on public.financial_profiles to authenticated;

create function public.save_financial_profile(p_household_id uuid, p_plan jsonb) returns public.financial_profiles
language plpgsql security definer set search_path = '' as $$
declare saved public.financial_profiles;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  -- A concurrent member removal must complete before or after this save.
  perform 1 from public.household_members where household_id = p_household_id and user_id = auth.uid() for key share;
  if not found then raise exception 'Household membership required' using errcode = '42501'; end if;
  if not public.valid_financial_plan(p_plan) then raise exception 'Invalid financial plan' using errcode = '22023'; end if;
  insert into public.financial_profiles(household_id, user_id, plan)
    values (p_household_id, auth.uid(), p_plan)
    on conflict (household_id, user_id) do update set plan = excluded.plan, updated_at = now()
    returning * into saved;
  return saved;
end $$;
revoke all on function public.save_financial_profile(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_financial_profile(uuid, jsonb) to authenticated;
