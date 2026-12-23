-- Whole-account deletion hard-deletes conversations. Release any unfinished
-- classification reservation and cascade its content-free accounting rows so
-- the existing delete_account transaction remains complete.
alter table public.ai_classification_usage
  drop constraint ai_classification_usage_conversation_id_fkey,
  add constraint ai_classification_usage_conversation_id_fkey
    foreign key(conversation_id) references public.ai_conversations(id) on delete cascade;

create function public.ai_release_classification_on_conversation_delete() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.ai_global_periods g set held=greatest(0,g.held-u.amount)
  from (
    select global_start,sum(reserved)::bigint amount
    from public.ai_classification_usage
    where conversation_id=old.id and state='reserved'
    group by global_start
  ) u where g.starts=u.global_start;
  return old;
end $$;
create trigger ai_conversation_release_classification before delete on public.ai_conversations
for each row execute function public.ai_release_classification_on_conversation_delete();
revoke all on function public.ai_release_classification_on_conversation_delete() from public,anon,authenticated;
