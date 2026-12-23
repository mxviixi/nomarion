#!/usr/bin/env node
import assert from 'node:assert/strict'
import {
  printFatal,
  readAccessToken,
  readState,
  runSql,
} from './infra-common.mjs'

try {
  const state = readState()
  assert.equal(state.project_ref, 'ybabqtixlamsmrzrczqw')
  assert.equal(state.project_name, 'nomarion')
  const token = readAccessToken()
  const query = (value) => runSql(token, state.project_ref, value)

  const [shape] = await query(`select
    to_regclass('public.life_inbox_items')::text as inbox_table,
    to_regclass('public.life_daily_capacity')::text as capacity_table,
    has_function_privilege('authenticated','public.mutate_life(uuid,uuid,text,jsonb)','execute') as mutate_rpc,
    has_function_privilege('anon','public.mutate_life(uuid,uuid,text,jsonb)','execute') as anonymous_mutate,
    has_function_privilege('authenticated','public.get_household_bootstrap(uuid)','execute') as bootstrap_rpc,
    has_function_privilege('anon','public.get_household_bootstrap(uuid)','execute') as anonymous_bootstrap,
    has_table_privilege('authenticated','public.life_inbox_items','select') as inbox_read,
    has_table_privilege('authenticated','public.life_inbox_items','insert,update,delete') as inbox_direct_write,
    (select action_writes_enabled from public.ai_runtime_policy where singleton) as action_writes_enabled,
    (select automatic_actions_enabled from public.ai_runtime_policy where singleton) as automatic_actions_enabled`)

  assert.deepEqual(shape, {
    inbox_table: 'life_inbox_items',
    capacity_table: 'life_daily_capacity',
    mutate_rpc: true,
    anonymous_mutate: false,
    bootstrap_rpc: true,
    anonymous_bootstrap: false,
    inbox_read: true,
    inbox_direct_write: false,
    action_writes_enabled: false,
    automatic_actions_enabled: false,
  })

  await query(`begin;
    create temp table phase_two_release_context on commit drop as
      select household_id as household,user_id as owner,gen_random_uuid() as item,
        gen_random_uuid() as create_request,gen_random_uuid() as capacity_request
      from public.household_members order by household_id,user_id limit 1;
    grant select on phase_two_release_context to authenticated;
    do $$ begin
      if not exists(select 1 from phase_two_release_context) then
        raise exception 'An existing household member is required';
      end if;
    end $$;
    select set_config('request.jwt.claim.sub',(select owner::text from phase_two_release_context),true);
    set local role authenticated;
    do $$ declare c record; saved jsonb; bootstrap jsonb; capacity jsonb; begin
      select * into c from phase_two_release_context;
      saved:=public.mutate_life(c.household,c.create_request,'inbox_save',jsonb_build_object(
        'id',c.item,'version',0,'title','Disposable Phase Two verification','details','',
        'visibility','personal','visibility_confirmed',false,'date',null,'time',null,
        'timezone','America/Chicago','estimated_minutes',null,'assignee_id',null));
      if saved->>'owner_id'<>c.owner::text or saved->>'title'<>'Disposable Phase Two verification' then
        raise exception 'Life Inbox owner binding failed';
      end if;
      bootstrap:=public.get_household_bootstrap(c.household);
      if bootstrap->>'selected_household_id'<>c.household::text then raise exception 'Household bootstrap failed'; end if;
      capacity:=public.save_life_daily_capacity(c.household,c.capacity_request,0,5,180);
      if (capacity->>'max_items')::integer<>5 or (capacity->>'max_minutes')::integer<>180 then
        raise exception 'Daily capacity save failed';
      end if;
    end $$;
    reset role;
    rollback;`)

  console.log('Hosted Phase Two verification passed. Synthetic Life writes rolled back; AI action gates remain disabled.')
} catch (error) {
  printFatal(error)
}
