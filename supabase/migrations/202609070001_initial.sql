create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 100),
  created_at timestamptz not null default now()
);
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_admin boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create table public.household_roles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  is_default boolean not null default false,
  unique (household_id, name),
  unique (household_id, id)
);
create table public.household_role_apps (
  role_id uuid not null references public.household_roles(id) on delete cascade,
  app_id text not null check (app_id in ('home','finance','health','travel','design')),
  primary key (role_id, app_id)
);
create table public.household_member_roles (
  household_id uuid not null,
  user_id uuid not null,
  role_id uuid not null,
  primary key (household_id,user_id,role_id),
  foreign key (household_id,user_id) references public.household_members(household_id,user_id) on delete cascade,
  foreign key (household_id,role_id) references public.household_roles(household_id,id) on delete cascade
);
create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash)=64),
  intended_email text check (intended_email is null or intended_email=lower(btrim(intended_email))),
  expires_at timestamptz not null,
  max_uses integer not null default 1 check (max_uses between 1 and 20),
  use_count integer not null default 0 check (use_count>=0 and use_count<=max_uses),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index household_members_user_idx on public.household_members(user_id);
create index household_member_roles_user_idx on public.household_member_roles(user_id);

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_roles enable row level security;
alter table public.household_role_apps enable row level security;
alter table public.household_member_roles enable row level security;
alter table public.household_invites enable row level security;

create function public.is_household_member(p_household_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select auth.uid() is not null and exists(select 1 from public.household_members m where m.household_id=p_household_id and m.user_id=auth.uid()) $$;
create function public.is_household_admin(p_household_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select auth.uid() is not null and exists(select 1 from public.household_members m where m.household_id=p_household_id and m.user_id=auth.uid() and m.is_admin) $$;
revoke all on function public.is_household_member(uuid), public.is_household_admin(uuid) from public,anon,authenticated;
grant execute on function public.is_household_member(uuid), public.is_household_admin(uuid) to authenticated;

create policy "profiles visible to shared household" on public.profiles for select to authenticated using (id=auth.uid() or exists(select 1 from public.household_members mine join public.household_members theirs using(household_id) where mine.user_id=auth.uid() and theirs.user_id=profiles.id));
create policy "own profile update" on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy "member household read" on public.households for select to authenticated using(public.is_household_member(id));
create policy "member roster read" on public.household_members for select to authenticated using(public.is_household_member(household_id));
create policy "member role read" on public.household_roles for select to authenticated using(public.is_household_member(household_id));
create policy "member role apps read" on public.household_role_apps for select to authenticated using(exists(select 1 from public.household_roles r where r.id=role_id and public.is_household_member(r.household_id)));
create policy "member assignments read" on public.household_member_roles for select to authenticated using(public.is_household_member(household_id));
create policy "admin invite metadata read" on public.household_invites for select to authenticated using(public.is_household_admin(household_id));

revoke all on public.profiles,public.households,public.household_members,public.household_roles,public.household_role_apps,public.household_member_roles,public.household_invites from public,anon,authenticated;
grant select on public.profiles,public.households,public.household_members,public.household_roles,public.household_role_apps,public.household_member_roles,public.household_invites to authenticated;
grant update(display_name) on public.profiles to authenticated;

create function public.lock_admin(p_household_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform 1 from public.households where id=p_household_id for update;
  if not found then raise exception 'Household not found'; end if;
  if not public.is_household_admin(p_household_id) then raise exception 'Household admin required' using errcode='42501'; end if;
end $$;
revoke all on function public.lock_admin(uuid) from public,anon,authenticated;

create function public.create_household(p_name text) returns uuid language plpgsql security definer set search_path='' as $$ declare h uuid; r uuid; begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  insert into public.households(name,created_by) values(btrim(p_name),auth.uid()) returning id into h;
  insert into public.household_members values(h,auth.uid(),true,now());
  insert into public.household_roles(household_id,name,is_default) values(h,'Household',true) returning id into r;
  insert into public.household_role_apps(role_id,app_id) select r,x from unnest(array['home','finance','health','travel','design']) x;
  insert into public.household_member_roles values(h,auth.uid(),r);
  return h;
end $$;
create function public.update_household_name(p_household_id uuid,p_name text) returns void language plpgsql security definer set search_path='' as $$ begin perform public.lock_admin(p_household_id); update public.households set name=btrim(p_name) where id=p_household_id; end $$;
create function public.set_member_admin(p_household_id uuid,p_user_id uuid,p_is_admin boolean) returns void language plpgsql security definer set search_path='' as $$ begin
  perform public.lock_admin(p_household_id);
  if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=p_user_id) then raise exception 'Member not found'; end if;
  if not p_is_admin and (select count(*) from public.household_members where household_id=p_household_id and is_admin)=1 and exists(select 1 from public.household_members where household_id=p_household_id and user_id=p_user_id and is_admin) then raise exception 'A household must retain an administrator'; end if;
  update public.household_members set is_admin=p_is_admin where household_id=p_household_id and user_id=p_user_id;
end $$;
create function public.create_household_role(p_household_id uuid,p_name text,p_app_ids text[]) returns uuid language plpgsql security definer set search_path='' as $$ declare r uuid; begin
  perform public.lock_admin(p_household_id);
  if exists(select 1 from unnest(coalesce(p_app_ids,array[]::text[])) x where x not in ('home','finance','health','travel','design')) then raise exception 'Unknown app'; end if;
  insert into public.household_roles(household_id,name) values(p_household_id,btrim(p_name)) returning id into r;
  insert into public.household_role_apps select r,x from (select distinct unnest(coalesce(p_app_ids,array[]::text[])) x) s;
  return r;
end $$;
create function public.update_household_role(p_role_id uuid,p_name text,p_app_ids text[]) returns void language plpgsql security definer set search_path='' as $$ declare h uuid; begin
  select household_id into h from public.household_roles where id=p_role_id; if h is null then raise exception 'Role not found'; end if; perform public.lock_admin(h);
  if exists(select 1 from unnest(coalesce(p_app_ids,array[]::text[])) x where x not in ('home','finance','health','travel','design')) then raise exception 'Unknown app'; end if;
  update public.household_roles set name=btrim(p_name) where id=p_role_id; delete from public.household_role_apps where role_id=p_role_id; insert into public.household_role_apps select p_role_id,x from (select distinct unnest(coalesce(p_app_ids,array[]::text[])) x) s;
end $$;
create function public.delete_household_role(p_role_id uuid) returns void language plpgsql security definer set search_path='' as $$ declare h uuid; begin select household_id into h from public.household_roles where id=p_role_id; if h is null then raise exception 'Role not found'; end if; perform public.lock_admin(h); delete from public.household_roles where id=p_role_id and not is_default; if not found then raise exception 'Default role cannot be deleted'; end if; end $$;
create function public.set_member_roles(p_household_id uuid,p_user_id uuid,p_role_ids uuid[]) returns void language plpgsql security definer set search_path='' as $$ begin
  perform public.lock_admin(p_household_id); if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=p_user_id) then raise exception 'Member not found'; end if;
  if exists(select 1 from unnest(coalesce(p_role_ids,array[]::uuid[])) x left join public.household_roles r on r.id=x and r.household_id=p_household_id where r.id is null) then raise exception 'Role belongs to another household'; end if;
  delete from public.household_member_roles where household_id=p_household_id and user_id=p_user_id; insert into public.household_member_roles select p_household_id,p_user_id,x from (select distinct unnest(coalesce(p_role_ids,array[]::uuid[])) x) s;
end $$;
create function public.create_household_invite(p_household_id uuid,p_intended_email text,p_expires_at timestamptz,p_max_uses integer,p_raw_token text) returns uuid language plpgsql security definer set search_path='' as $$ declare i uuid; begin
  perform public.lock_admin(p_household_id); if length(p_raw_token)<43 then raise exception 'Invite token is too short'; end if; if p_expires_at<=now() or p_expires_at>now()+interval '30 days' then raise exception 'Invalid expiry'; end if; if p_intended_email is not null and p_max_uses<>1 then raise exception 'Email invitations must be single use'; end if;
  insert into public.household_invites(household_id,token_hash,intended_email,expires_at,max_uses,created_by) values(p_household_id,encode(extensions.digest(p_raw_token,'sha256'),'hex'),nullif(lower(btrim(p_intended_email)),''),p_expires_at,p_max_uses,auth.uid()) returning id into i; return i;
end $$;
create function public.accept_household_invite(raw_token text) returns uuid language plpgsql security definer set search_path='' as $$ declare i public.household_invites; v_email text; begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if; if length(raw_token)<43 then raise exception 'Invalid invitation'; end if;
  select * into i from public.household_invites where token_hash=encode(extensions.digest(raw_token,'sha256'),'hex') for update;
  if i.id is not null and exists(select 1 from public.household_members m where m.household_id=i.household_id and m.user_id=auth.uid()) then return i.household_id; end if;
  if i.id is null or i.revoked_at is not null or i.expires_at<=now() or i.use_count>=i.max_uses then raise exception 'Invitation is invalid or expired'; end if;
  select lower(u.email) into v_email from auth.users u where u.id=auth.uid(); if i.intended_email is not null and i.intended_email<>v_email then raise exception 'Invitation is for another email address' using errcode='42501'; end if;
  insert into public.household_members(household_id,user_id) values(i.household_id,auth.uid()) on conflict do nothing;
  if found then update public.household_invites set use_count=use_count+1 where id=i.id; end if; return i.household_id;
end $$;
create function public.revoke_household_invite(p_invite_id uuid) returns void language plpgsql security definer set search_path='' as $$ declare h uuid; begin select household_id into h from public.household_invites where id=p_invite_id; if h is null then raise exception 'Invite not found'; end if; perform public.lock_admin(h); update public.household_invites set revoked_at=now() where id=p_invite_id; end $$;
create function public.remove_household_member(p_household_id uuid,p_user_id uuid) returns void language plpgsql security definer set search_path='' as $$ declare memberships integer; begin
  perform public.lock_admin(p_household_id); perform 1 from public.household_members where household_id=p_household_id and user_id=p_user_id for update; if not found then raise exception 'Member not found'; end if;
  if (select is_admin from public.household_members where household_id=p_household_id and user_id=p_user_id) and (select count(*) from public.household_members where household_id=p_household_id and is_admin)=1 then raise exception 'A household must retain an administrator'; end if;
  perform 1 from public.profiles where id=p_user_id for update;
  select count(*) into memberships from public.household_members where user_id=p_user_id; if memberships<=1 then raise exception 'A user must retain a household'; end if;
  delete from public.household_members where household_id=p_household_id and user_id=p_user_id;
end $$;

create function public.hook_validate_invited_signup(event jsonb) returns jsonb language plpgsql security definer set search_path='' as $$ declare token text; requested_email text; i public.household_invites; begin
  token:=event->'user'->'user_metadata'->>'nomarion_invite_token'; requested_email:=lower(event->'user'->>'email');
  if token is null or length(token)<43 then return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','A valid Nomarion household invitation is required')); end if;
  select * into i from public.household_invites where token_hash=encode(extensions.digest(token,'sha256'),'hex');
  if i.id is null or i.revoked_at is not null or i.expires_at<=now() or i.use_count>=i.max_uses or (i.intended_email is not null and i.intended_email<>requested_email) then return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Invitation is invalid, expired, or intended for another email')); end if;
  return '{}'::jsonb;
end $$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$ declare h uuid; r uuid; token text; i public.household_invites; begin
  insert into public.profiles(id,display_name) values(new.id,nullif(btrim(new.raw_user_meta_data->>'display_name'),''));
  token:=new.raw_user_meta_data->>'nomarion_invite_token';
  if token is not null then select * into i from public.household_invites where token_hash=encode(extensions.digest(token,'sha256'),'hex') for update; end if;
  if token is not null then
    if i.id is null or i.revoked_at is not null or i.expires_at<=now() or i.use_count>=i.max_uses or (i.intended_email is not null and i.intended_email<>lower(new.email)) then raise exception 'Invitation became invalid before account creation'; end if;
    insert into public.household_members(household_id,user_id) values(i.household_id,new.id); update public.household_invites set use_count=use_count+1 where id=i.id; return new;
  end if;
  insert into public.households(name,created_by) values(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'),''),'My')||'''s household',new.id) returning id into h;
  insert into public.household_members values(h,new.id,true,now()); insert into public.household_roles(household_id,name,is_default) values(h,'Household',true) returning id into r;
  insert into public.household_role_apps(role_id,app_id) select r,x from unnest(array['home','finance','health','travel','design']) x; insert into public.household_member_roles values(h,new.id,r); return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

revoke all on function public.create_household(text),public.update_household_name(uuid,text),public.set_member_admin(uuid,uuid,boolean),public.create_household_role(uuid,text,text[]),public.update_household_role(uuid,text,text[]),public.delete_household_role(uuid),public.set_member_roles(uuid,uuid,uuid[]),public.create_household_invite(uuid,text,timestamptz,integer,text),public.accept_household_invite(text),public.revoke_household_invite(uuid),public.remove_household_member(uuid,uuid),public.hook_validate_invited_signup(jsonb),public.handle_new_user() from public,anon,authenticated;
grant execute on function public.create_household(text),public.update_household_name(uuid,text),public.set_member_admin(uuid,uuid,boolean),public.create_household_role(uuid,text,text[]),public.update_household_role(uuid,text,text[]),public.delete_household_role(uuid),public.set_member_roles(uuid,uuid,uuid[]),public.create_household_invite(uuid,text,timestamptz,integer,text),public.accept_household_invite(text),public.revoke_household_invite(uuid),public.remove_household_member(uuid,uuid) to authenticated;
grant execute on function public.hook_validate_invited_signup(jsonb) to supabase_auth_admin;
grant select on public.household_invites to supabase_auth_admin;
