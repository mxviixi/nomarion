#!/usr/bin/env node
// Explicit production release check. Every synthetic record is rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readAccessToken, readState, runSql, sqlLiteral } from './infra-common.mjs';
if (process.argv[2] !== '--live') throw new Error('Use --live only for an authorized production Notes release.');
const state = readState();
assert.equal(state.project_ref, 'ybabqtixlamsmrzrczqw');
const token = readAccessToken();
const household = randomUUID(), note = randomUUID(), block = randomUUID(), mutation = randomUUID();
const q = sqlLiteral;
const result = await runSql(token, state.project_ref, `begin;
insert into public.households(id,name,created_by) values(${q(household)},'Notes formatting release verification',(select id from public.profiles order by id limit 1));
insert into public.household_members(household_id,user_id,is_admin) select ${q(household)},id,true from public.profiles order by id limit 2;
select set_config('request.jwt.claim.sub',(select user_id::text from public.household_members where household_id=${q(household)} order by user_id limit 1),true);
set local role authenticated;
do $$
declare n public.household_notes; r jsonb; rich jsonb := '{"text":"QA lunch","kind":"check","inline":[{"text":"QA ","bold":true},{"text":"lunch","italic":true,"highlight":true,"href":"https://example.com"}]}';
begin
 n := public.create_household_note(${q(household)},${q(note)},${q(block)},'QA lunch');
 r := public.mutate_household_note(${q(note)},${q(mutation)},'edit',1,${q(block)},rich);
 if r#>'{note,blocks,0,inline}' <> rich->'inline' then raise exception 'Rich write failed'; end if;
 r := public.mutate_household_note(${q(note)},${q(mutation)},'edit',1,${q(block)},rich);
 if (r#>>'{note,revision}')::int <> 2 then raise exception 'Replay failed'; end if;
 r := public.mutate_household_note(${q(note)},gen_random_uuid(),'check',1,${q(block)},'true');
 if r#>'{note,blocks,0,inline}' <> rich->'inline' or (r#>>'{note,blocks,0,version}')::int <> 2 then raise exception 'Completion changed text'; end if;
 r := public.mutate_household_note(${q(note)},gen_random_uuid(),'edit',1,${q(block)},rich);
 if r->'conflict' <> 'true' then raise exception 'Stale formatting accepted'; end if;
 begin
  perform public.mutate_household_note(${q(note)},gen_random_uuid(),'edit',2,${q(block)},'{"text":"bad","kind":"text","inline":[{"text":"bad","href":"javascript:alert(1)"}]}');
  raise exception 'Unsafe link accepted';
 exception when invalid_parameter_value then null; end;
 if not exists(select 1 from public.household_notes where id=${q(note)} and search_text ilike '%QA lunch%') then raise exception 'Plain search failed'; end if;
 r := public.mutate_household_note(${q(note)},gen_random_uuid(),'restore',3,null,'1');
 if r#>'{note,blocks,0,inline}' is not null then raise exception 'Legacy restore failed'; end if;
 r := public.mutate_household_note(${q(note)},gen_random_uuid(),'restore',4,null,'2');
 if r#>'{note,blocks,0,inline}' <> rich->'inline' then raise exception 'Rich restore failed'; end if;
 begin
  update public.household_notes set title='Denied' where id=${q(note)};
  raise exception 'Direct write accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select user_id::text from public.household_members where household_id=${q(household)} order by user_id offset 1 limit 1),true);
set local role authenticated;
do $$ begin
 if not exists(select 1 from public.household_notes where id=${q(note)}) then raise exception 'Peer read failed'; end if;
 perform public.mutate_household_note(${q(note)},gen_random_uuid(),'add',5,gen_random_uuid(),jsonb_build_object('text','QA next','kind','number','after',${q(block)}));
end $$;
reset role;
select set_config('request.jwt.claim.sub',${q(randomUUID())},true); set local role authenticated;
do $$ begin
 if exists(select 1 from public.household_notes where id=${q(note)}) or exists(select 1 from public.household_note_revisions where note_id=${q(note)}) then raise exception 'Outsider read allowed'; end if;
 begin
  perform public.mutate_household_note(${q(note)},gen_random_uuid(),'title',1,null,'"Denied"');
  raise exception 'Outsider write allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select (select count(*) from pg_class where relnamespace='public'::regnamespace and relname in ('household_notes','household_note_revisions') and relrowsecurity) as rls,
 has_function_privilege('anon','public.mutate_household_note(uuid,uuid,text,bigint,uuid,jsonb)','execute') as anonymous_write,
 has_function_privilege('authenticated','public.validate_note_inline(jsonb,text)','execute') as direct_validator;
rollback;`);
const checks = result.find(row => 'rls' in row);
assert.equal(Number(checks?.rls), 2);
assert.equal(checks?.anonymous_write, false);
assert.equal(checks?.direct_validator, false);
const [remaining] = await runSql(token, state.project_ref, `select count(*) as count from public.households where id=${q(household)}`);
assert.equal(Number(remaining.count), 0);
console.log('Hosted Notes formatting verification passed; all synthetic data rolled back.');
