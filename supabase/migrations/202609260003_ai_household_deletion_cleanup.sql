-- Whole-account deletion removes a sole-member household before its later
-- per-user AI cleanup. Make household removal clear private AI content first,
-- while preserving content-free settled ledgers where the account survives.
create function public.ai_cleanup_deleted_household() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.ai_periods p set held=greatest(0,p.held-t.amount)
  from (
    select period_id,sum(amount)::bigint amount from (
      select s.week_id period_id,s.included amount from public.ai_steps s join public.ai_runs r on r.id=s.run_id join public.ai_conversations c on c.id=r.conversation_id where c.household_id=old.id and s.state='reserved'
      union all
      select s.month_id,s.included from public.ai_steps s join public.ai_runs r on r.id=s.run_id join public.ai_conversations c on c.id=r.conversation_id where c.household_id=old.id and s.state='reserved'
    ) x group by period_id
  ) t where p.id=t.period_id;
  update public.ai_global_periods g set held=greatest(0,g.held-t.amount)
  from (
    select s.global_start,sum(s.reserved)::bigint amount from public.ai_steps s join public.ai_runs r on r.id=s.run_id join public.ai_conversations c on c.id=r.conversation_id where c.household_id=old.id and s.state='reserved' group by s.global_start
  ) t where g.starts=t.global_start;
  delete from public.ai_steps s using public.ai_runs r,public.ai_conversations c where s.run_id=r.id and r.conversation_id=c.id and c.household_id=old.id;
  delete from public.ai_messages m using public.ai_conversations c where m.conversation_id=c.id and c.household_id=old.id;
  delete from public.ai_attachments a using public.ai_conversations c where a.conversation_id=c.id and c.household_id=old.id;
  delete from public.ai_proposals p using public.ai_conversations c where p.conversation_id=c.id and c.household_id=old.id;
  delete from public.ai_runs r using public.ai_conversations c where r.conversation_id=c.id and c.household_id=old.id;
  delete from public.ai_conversations where household_id=old.id;
  return old;
end $$;
create trigger household_cleanup_ai before delete on public.households
for each row execute function public.ai_cleanup_deleted_household();
revoke all on function public.ai_cleanup_deleted_household() from public,anon,authenticated;
