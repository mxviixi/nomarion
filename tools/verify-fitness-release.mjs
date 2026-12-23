#!/usr/bin/env node
// Explicit release verification. All synthetic writes roll back in one transaction.
// Existing member IDs are used only inside SQL for authorization checks, never output.
import assert from 'node:assert/strict';
import { readAccessToken, readState, runSql, printFatal } from './infra-common.mjs';
if (process.argv[2] !== '--live') throw new Error('Use --live only for an authorized production release.');
const state = readState();
assert.equal(state.project_ref, 'ybabqtixlamsmrzrczqw');
try {
  const token = readAccessToken();
  const q = (sql) => runSql(token, state.project_ref, sql);
  const [grants] = await q(`select
    (select relrowsecurity from pg_class where oid='public.fitness_entries'::regclass) as rls,
    has_table_privilege('authenticated','public.fitness_entries','select') as owner_read,
    has_table_privilege('authenticated','public.fitness_entries','insert,update,delete') as direct_write,
    has_table_privilege('anon','public.fitness_entries','select') as anon_read,
    has_function_privilege('authenticated','public.save_fitness_entry(uuid,uuid,integer,jsonb)','execute') as save_rpc,
    has_function_privilege('anon','public.save_fitness_entry(uuid,uuid,integer,jsonb)','execute') as anon_rpc,
    (select count(*) from public.household_roles r where r.is_default and not exists
      (select 1 from public.household_role_apps a where a.role_id=r.id and a.app_id='fitness')) as missing_default_apps`);
  assert.equal(grants.rls, true);
  assert.equal(grants.owner_read, true);
  assert.equal(grants.direct_write, false);
  assert.equal(grants.anon_read, false);
  assert.equal(grants.save_rpc, true);
  assert.equal(grants.anon_rpc, false);
  assert.equal(Number(grants.missing_default_apps), 0);
  await q(`begin;
    create temp table fitness_release_context on commit drop as
      select m.household_id as household, m.user_id as owner,
        coalesce((select x.user_id from public.household_members x where x.household_id=m.household_id and x.user_id<>m.user_id limit 1),gen_random_uuid()) as peer,
        gen_random_uuid() as plan, gen_random_uuid() as workout, gen_random_uuid() as goal
      from public.household_members m order by m.household_id,m.user_id limit 1;
    grant select on fitness_release_context to authenticated;
    do $$ begin if not exists(select 1 from fitness_release_context) then raise exception 'No membership available for release verification'; end if; end $$;
    select set_config('request.jwt.claim.sub',(select owner::text from fitness_release_context),true);
    set local role authenticated;
    do $$ declare c record; saved jsonb;
      value jsonb := '{"kind":"plan","title":"Disposable fitness release check","date":"2026-09-15","minutes":30,"details":"Synthetic transaction only","target":10,"current":0,"unit":"workouts","source_plan":null}'::jsonb;
    begin
      select * into c from fitness_release_context;
      saved := public.save_fitness_entry(c.household,c.plan,0,value);
      if saved->>'owner_id' <> c.owner::text or (saved->>'version')::int <> 1 then raise exception 'Owner save failed'; end if;
      saved := public.save_fitness_entry(c.household,c.plan,0,value);
      if (saved->>'version')::int <> 1 then raise exception 'Retry duplicated save'; end if;
      saved := public.save_fitness_entry(c.household,c.plan,1,value || '{"title":"Updated disposable check"}'::jsonb);
      if (saved->>'version')::int <> 2 then raise exception 'Versioned update failed'; end if;
      begin
        perform public.save_fitness_entry(c.household,c.plan,1,value);
        raise exception 'Stale save was accepted';
      exception when raise_exception then if sqlerrm <> 'Fitness edit conflict' then raise; end if; end;
      perform public.save_fitness_entry(c.household,c.workout,0,value || jsonb_build_object('kind','workout','source_plan',c.plan));
      perform public.save_fitness_entry(c.household,c.goal,0,value || '{"kind":"goal","current":4}'::jsonb);
      if (select count(*) from public.fitness_entries where id in(c.plan,c.workout,c.goal)) <> 3 then raise exception 'Owner readback failed'; end if;
      begin
        update public.fitness_entries set minutes=99 where id=c.plan;
        raise exception 'Direct writes were accepted';
      exception when insufficient_privilege then null; end;
    end $$;
    reset role;
    select set_config('request.jwt.claim.sub',(select peer::text from fitness_release_context),true);
    set local role authenticated;
    do $$ declare c record; begin
      select * into c from fitness_release_context;
      if exists(select 1 from public.fitness_entries where id in(c.plan,c.workout,c.goal)) then raise exception 'Peer could read personal records'; end if;
      begin
        perform public.delete_fitness_entry(c.household,c.plan,2);
        raise exception 'Peer could delete personal records';
      exception when insufficient_privilege then null; end;
    end $$;
    reset role;
    select set_config('request.jwt.claim.sub',(select owner::text from fitness_release_context),true);
    set local role authenticated;
    do $$ declare c record; begin
      select * into c from fitness_release_context;
      perform public.delete_fitness_entry(c.household,c.plan,2);
      if not exists(select 1 from public.fitness_entries where id=c.workout and source_plan is null) then raise exception 'Plan deletion lost history'; end if;
      perform public.delete_fitness_entry(c.household,c.workout,1);
      perform public.delete_fitness_entry(c.household,c.goal,1);
    end $$;
    rollback;`);
  console.log('Hosted Fitness verification passed: RLS/grants, default app registration, owner save/read/update/retry, goals, workout linkage, peer isolation, direct-write denial, stale edits and retained history. All synthetic writes rolled back.');
} catch (error) { printFatal(error); }
