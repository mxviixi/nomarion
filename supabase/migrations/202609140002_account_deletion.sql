-- Whole-account deletion is user-initiated and server-authoritative. Shared
-- household history keeps opaque actor UUIDs, while private records and sole-
-- member households are removed. A sole administrator must appoint another
-- administrator before deleting their account.
create function public.delete_account(p_confirmation text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_issued_at bigint := coalesce((auth.jwt() ->> 'iat')::bigint, 0);
  v_blocked text;
begin
  if v_user is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;
  if p_confirmation is distinct from 'DELETE MY ACCOUNT' then
    raise exception 'CONFIRMATION_REQUIRED' using errcode = '22023';
  end if;
  if v_issued_at = 0 or to_timestamp(v_issued_at) < now() - interval '5 minutes' then
    raise exception 'RECENT_AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = v_user for update;
  if not found then return; end if;

  -- Match the administration lock order and serialize membership decisions.
  perform 1 from public.households h
    join public.household_members m on m.household_id = h.id
    where m.user_id = v_user order by h.id for update of h;

  select string_agg(h.name, ', ' order by h.name) into v_blocked
  from public.households h
  join public.household_members mine on mine.household_id = h.id
  where mine.user_id = v_user and mine.is_admin
    and (select count(*) from public.household_members m where m.household_id = h.id) > 1
    and not exists (
      select 1 from public.household_members other
      where other.household_id = h.id and other.user_id <> v_user and other.is_admin
    );
  if v_blocked is not null then
    raise exception 'ACCOUNT_TRANSFER_REQUIRED' using detail = v_blocked;
  end if;

  -- A household with no remaining person has no shared-data owner.
  delete from public.households h
  using public.household_members mine
  where mine.household_id = h.id and mine.user_id = v_user
    and (select count(*) from public.household_members m where m.household_id = h.id) = 1;

  -- Surviving shared households retain an accountable creator. Invitations
  -- made by the departing account are revoked by deletion.
  update public.households h set created_by = (
    select m.user_id from public.household_members m
    where m.household_id = h.id and m.user_id <> v_user
    order by m.is_admin desc, m.joined_at, m.user_id limit 1
  ) where h.created_by = v_user;
  delete from public.household_invites where created_by = v_user;

  -- Remove access granted to this person from health profiles they do not own.
  delete from public.health_access_grants where grantee_id = v_user;

  -- Release unsettled AI reservations before removing private AI content.
  update public.ai_periods p set held = greatest(0, p.held - totals.amount)
  from (
    select period_id, sum(amount)::bigint amount from (
      select s.week_id period_id, s.included amount
      from public.ai_steps s join public.ai_runs r on r.id = s.run_id
      where r.user_id = v_user and s.state = 'reserved'
      union all
      select s.month_id, s.included
      from public.ai_steps s join public.ai_runs r on r.id = s.run_id
      where r.user_id = v_user and s.state = 'reserved'
    ) released group by period_id
  ) totals where p.id = totals.period_id;
  update public.ai_global_periods g set held = greatest(0, g.held - totals.amount)
  from (
    select s.global_start, sum(s.reserved)::bigint amount
    from public.ai_steps s join public.ai_runs r on r.id = s.run_id
    where r.user_id = v_user and s.state = 'reserved' group by s.global_start
  ) totals where g.starts = totals.global_start;

  delete from public.ai_messages where conversation_id in (select id from public.ai_conversations where user_id = v_user);
  delete from public.ai_attachments where conversation_id in (select id from public.ai_conversations where user_id = v_user);
  delete from public.ai_proposals where conversation_id in (select id from public.ai_conversations where user_id = v_user);
  delete from public.ai_steps where run_id in (select id from public.ai_runs where user_id = v_user);
  delete from public.ai_runs where user_id = v_user;
  delete from public.ai_conversations where user_id = v_user;
  delete from public.ai_period_carries where source_id in (select id from public.ai_periods where user_id = v_user)
    or target_id in (select id from public.ai_periods where user_id = v_user);
  delete from public.ai_ledger where user_id = v_user;
  delete from public.ai_grants where user_id = v_user;
  delete from public.ai_periods where user_id = v_user;
  delete from public.ai_accounts where user_id = v_user;

  -- Avoid leaving a departed assignee in current shared plans. Historical actor
  -- UUIDs remain as non-resolvable audit attribution after the profile is gone.
  update public.home_plans set assignee = null where assignee = v_user;

  -- Deleting the Auth row cascades the profile, memberships, personal Finance
  -- and Health data, and Supabase Auth session material in one transaction.
  delete from auth.users where id = v_user;
end $$;

revoke all on function public.delete_account(text) from public, anon, authenticated;
grant execute on function public.delete_account(text) to authenticated;
