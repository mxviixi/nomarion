#!/usr/bin/env node
// Explicit live QA: creates only a disposable isolated household, then removes it.
// Does not print existing account identities, tokens or household data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readAccessToken, readState, runSql, sqlLiteral, printFatal } from './infra-common.mjs';
if (!['--live','--cleanup'].includes(process.argv[2])) throw new Error('Use --live only for an authorized production release.');
const state=readState();
assert.equal(state.project_ref,'ybabqtixlamsmrzrczqw');
const token=readAccessToken();
const household=randomUUID();
const q=sql=>runSql(token,state.project_ref,sql);
const actor=(offset=0)=>`select set_config('request.jwt.claim.sub',(select user_id::text from public.household_members where household_id=${sqlLiteral(household)} order by user_id offset ${offset} limit 1),true); set local role authenticated;`;
const mutate=(op,data,id=randomUUID())=>`public.mutate_home(${sqlLiteral(household)},${sqlLiteral(id)},${sqlLiteral(op)},${sqlLiteral(JSON.stringify(data))}::jsonb)`;
async function cleanupHousehold(id) {
  assert.match(id,/^[0-9a-f-]{36}$/);
  const scoped=sqlLiteral(id);
  await q(`begin;
    do $$ begin if not exists(select 1 from public.households where id=${scoped} and name='Home release verification') then raise exception 'QA household identity mismatch'; end if; end $$;
    ${['home_stock_movements','home_events','home_plan_supplies','home_occurrences','home_plans','home_items','home_settings','home_mutation_receipts'].map(table=>`delete from public.${table} where household_id=${scoped};`).join('\n')}
    delete from public.households where id=${scoped} and name='Home release verification'; commit;`);
  const [remaining]=await q(`select count(*) as remaining from public.households where id=${scoped}`);
  assert.equal(Number(remaining.remaining),0);
  console.log('Disposable Home QA household and all associated records removed.');
}
if(process.argv[2]==='--cleanup') { await cleanupHousehold(process.argv[3]); process.exit(0); }
let created=false;
try {
  const [checks]=await q(`select
    (select count(*) from pg_class where relnamespace='public'::regnamespace and relname in ('home_settings','home_items','home_plans','home_plan_supplies','home_occurrences','home_events','home_stock_movements','home_mutation_receipts') and relrowsecurity) as rls,
    has_function_privilege('authenticated','public.mutate_home(uuid,uuid,text,jsonb)','execute') as member_rpc,
    has_function_privilege('anon','public.mutate_home(uuid,uuid,text,jsonb)','execute') as anon_rpc,
    (select count(*) from pg_publication_tables where pubname='supabase_realtime' and tablename in ('home_settings','home_items','home_plans','home_occurrences','home_events')) as realtime`);
  assert.equal(Number(checks.rls),8);assert.equal(checks.member_rpc,true);assert.equal(checks.anon_rpc,false);assert.equal(Number(checks.realtime),5);
  // Mark cleanup required before setup: an uncertain response may still have committed.
  created=true;
  await q(`begin;
    insert into public.households(id,name,created_by) values(${sqlLiteral(household)},'Home release verification',(select id from public.profiles order by id limit 1));
    insert into public.household_members(household_id,user_id,is_admin) select ${sqlLiteral(household)},id,true from public.profiles order by id limit 2;
    ${actor()}
    select ${mutate('settings',{version:0,timezone:'America/Chicago',currency:'USD'})};
    select ${mutate('item_save',{kind:'supply',name:'QA filter',unit:'each',balance:2,minimum:1,target:3})};
    commit;`);
  const [fixture]=await q(`select id,version from public.home_items where household_id=${sqlLiteral(household)}`);
  const planData={kind:'maintenance',title:'QA replace filter',repeat_unit:'months',repeat_every:3,repeat_mode:'completion',due_date:'2026-01-31',supplies:[{item_id:fixture.id,quantity:1}]};
  await q(`begin;${actor()} select ${mutate('plan_save',planData)};commit;`);
  const [work]=await q(`select o.id,o.version,p.version as plan_version from public.home_occurrences o join public.home_plans p on p.id=o.plan_id where o.household_id=${sqlLiteral(household)} and o.status='open'`);
  const payload={id:work.id,version:work.version,plan_version:work.plan_version,performed_on:'2026-02-02',supplies:[{item_id:fixture.id,quantity:1}]};
  const requests=[randomUUID(),randomUUID()];
  const results=await Promise.allSettled(requests.map((id,index)=>q(`begin;${actor(index)}select ${mutate('complete',payload,id)} as result;commit;`)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,'Exactly one simultaneous completion must succeed');
  const failed=results.find(r=>r.status==='rejected');assert.match(String(failed.reason),/CONFLICT/);
  const winner=results.findIndex(r=>r.status==='fulfilled');
  await q(`begin;${actor(winner)}select ${mutate('complete',payload,requests[winner])};commit;`);
  const [verified]=await q(`select balance,(select count(*) from public.home_events where household_id=${sqlLiteral(household)} and kind='complete') as completions,
    (select due_date from public.home_occurrences where household_id=${sqlLiteral(household)} and status='open') as next_date,
    (select sum(quantity) from public.home_stock_movements where household_id=${sqlLiteral(household)}) as ledger
    from public.home_items where id=${sqlLiteral(fixture.id)}`);
  assert.equal(Number(verified.balance),1);assert.equal(Number(verified.ledger),1);assert.equal(Number(verified.completions),1);assert.equal(verified.next_date,'2026-05-02');
  const hidden=await q(`begin;select set_config('request.jwt.claim.sub',${sqlLiteral(randomUUID())},true);set local role authenticated;
    select count(*) as visible from public.home_items where household_id=${sqlLiteral(household)};rollback;`);
  assert.equal(Number(hidden.find(r=>'visible' in r).visible),0);
  const direct=await Promise.allSettled([q(`begin;${actor()}update public.home_items set balance=99 where id=${sqlLiteral(fixture.id)};rollback;`)]);
  assert.equal(direct[0].status,'rejected');assert.match(String(direct[0].reason),/permission denied/);
  console.log('Hosted Home verification passed: RLS, RPC grants, Realtime publication, shared access, concurrent completion, exact replay, recurrence and ledger reconciliation.');
} catch(error) { printFatal(error,[token]); }
finally {
  if(created) {
    try {
      await cleanupHousehold(household);
    } catch(error) { printFatal(error,[token]); console.error('Home QA cleanup needs attention. Synthetic household ID:',household); }
  }
}
