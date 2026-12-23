-- Load the signed-in account's household navigation and selected-household
-- authorization context in one read-only request. Every relation is explicitly
-- constrained by auth.uid(); SECURITY DEFINER is used only to avoid recursive
-- RLS evaluation while assembling the response.
create function public.get_household_bootstrap(p_household_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_actor uuid := auth.uid();
  v_selected uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  select m.household_id
  into v_selected
  from public.household_members m
  where m.user_id=v_actor
    and (p_household_id is null or m.household_id=p_household_id)
  order by m.joined_at desc,m.household_id
  limit 1;

  if v_selected is null and p_household_id is not null then
    select m.household_id
    into v_selected
    from public.household_members m
    where m.user_id=v_actor
    order by m.joined_at desc,m.household_id
    limit 1;
  end if;

  return jsonb_build_object(
    'households',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',h.id,'name',h.name,'created_by',h.created_by,'created_at',h.created_at
      ) order by mine.joined_at desc,h.id)
      from public.household_members mine
      join public.households h on h.id=mine.household_id
      where mine.user_id=v_actor
    ),'[]'::jsonb),
    'current_household_id',v_selected,
    'members',coalesce((
      select jsonb_agg(jsonb_build_object(
        'household_id',m.household_id,'user_id',m.user_id,'is_admin',m.is_admin,
        'joined_at',m.joined_at,'profile',jsonb_build_object(
          'id',p.id,'display_name',p.display_name
        )
      ) order by m.joined_at,m.user_id)
      from public.household_members mine
      join public.household_members m on m.household_id=mine.household_id
      join public.profiles p on p.id=m.user_id
      where mine.user_id=v_actor and mine.household_id=v_selected
    ),'[]'::jsonb),
    'roles',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'household_id',r.household_id,'name',r.name,
        'is_default',r.is_default,'apps',coalesce((
          select jsonb_agg(a.app_id order by a.app_id)
          from public.household_role_apps a where a.role_id=r.id
        ),'[]'::jsonb)
      ) order by r.is_default desc,r.name,r.id)
      from public.household_members mine
      join public.household_roles r on r.household_id=mine.household_id
      where mine.user_id=v_actor and mine.household_id=v_selected
    ),'[]'::jsonb),
    'assignments',coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',a.user_id,'role_id',a.role_id
      ) order by a.user_id,a.role_id)
      from public.household_members mine
      join public.household_member_roles a on a.household_id=mine.household_id
      where mine.user_id=v_actor and mine.household_id=v_selected
    ),'[]'::jsonb)
  );
end
$$;

revoke all on function public.get_household_bootstrap(uuid) from public,anon,authenticated;
grant execute on function public.get_household_bootstrap(uuid) to authenticated;
