-- One transaction per verified business outcome; both event and purchase deduplication.
create function public.ai_billing_apply(p_event text,p_user uuid,p_source text,p_amount bigint,p_tier text,p_start timestamptz,p_end timestamptz,p_customer text,p_subscription text,p_version bigint,p_reverse boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare e jsonb; a public.ai_accounts; carry bigint:=0; carry_held bigint:=0; target uuid; prior public.ai_grants;
begin
  e:=public.ai_entitlements(p_user);
  select * into a from public.ai_accounts where user_id=p_user for update;
  insert into public.ai_billing_events(id) values(p_event) on conflict do nothing;
  if not found then return; end if;
  if p_customer is not null and a.customer_id is not null and a.customer_id<>p_customer then raise exception 'BILLING_IDENTITY_CONFLICT'; end if;
  if p_reverse then
    select * into prior from public.ai_grants where source=p_source and user_id=p_user for update;
    if found and not prior.reversed then
      update public.ai_grants set reversed=true,review_required=remaining<amount,remaining=0 where id=prior.id;
      insert into public.ai_ledger(user_id,source,kind,amount) values(p_user,p_source||':reversal','reversal',-prior.remaining) on conflict do nothing;
    end if;
    return;
  end if;
  if p_amount>0 then
    if p_amount not in (2000000,4000000,10000000) then raise exception 'INVALID_GRANT'; end if;
    insert into public.ai_grants(user_id,source,amount,remaining) values(p_user,p_source,p_amount,p_amount) on conflict(source) do nothing;
    if found then insert into public.ai_ledger(user_id,source,kind,amount) values(p_user,p_source,'purchase',p_amount); end if;
  end if;
  if p_tier is not null and p_version>a.billing_version then
    if p_tier not in ('base','premium','max') then raise exception 'INVALID_PLAN'; end if;
    if p_tier<>'base' and (p_start is null or p_end<=p_start) then raise exception 'INVALID_PERIOD'; end if;
    -- Paid activation carries Base usage and reservations into its first period.
    if e->>'tier'='base' and p_tier<>'base' then
      select used,held into carry,carry_held from public.ai_periods where id=(e->>'monthId')::uuid;
      insert into public.ai_periods(user_id,kind,starts,ends,allowance,used,held)
        values(p_user,'month',p_start,p_end,case p_tier when 'max' then 15000000 else 5000000 end,carry,carry_held)
        on conflict(user_id,kind,starts) do nothing returning id into target;
      if target is not null and carry_held>0 then
        insert into public.ai_period_carries(source_id,target_id) values((e->>'monthId')::uuid,target);
      end if;
    end if;
    update public.ai_accounts set tier=p_tier,paid_start=p_start,paid_end=p_end,customer_id=coalesce(p_customer,customer_id),subscription_id=coalesce(p_subscription,subscription_id),billing_version=p_version where user_id=p_user;
  elsif p_customer is not null then
    update public.ai_accounts set customer_id=p_customer where user_id=p_user;
  end if;
end $$;
revoke all on function public.ai_billing_apply(text,uuid,text,bigint,text,timestamptz,timestamptz,text,text,bigint,boolean) from public,anon,authenticated;
grant execute on function public.ai_billing_apply(text,uuid,text,bigint,text,timestamptz,timestamptz,text,text,bigint,boolean) to service_role;
