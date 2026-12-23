create function public.ai_classification_fail(p_id uuid,p_charge bigint) returns void
language plpgsql security definer set search_path='' as $$
declare u public.ai_classification_usage;
begin
 select * into u from public.ai_classification_usage where id=p_id for update;
 if not found or u.state='settled' then return; end if;
 if p_charge<0 or p_charge>u.reserved then raise exception 'USAGE_REQUIRES_REVIEW'; end if;
 perform 1 from public.ai_global_periods where starts=u.global_start for update;
 update public.ai_global_periods set held=held-u.reserved,used=used+p_charge where starts=u.global_start;
 update public.ai_classification_usage set state='settled',actual=p_charge,provider_id='unknown' where id=p_id;
 insert into public.ai_operational_alerts(source,kind,amount) values(p_id::text,'CLASSIFICATION_FAILED',p_charge) on conflict do nothing;
end $$;
revoke all on function public.ai_classification_fail(uuid,bigint) from public,anon,authenticated;
grant execute on function public.ai_classification_fail(uuid,bigint) to service_role;
