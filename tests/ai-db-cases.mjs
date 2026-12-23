import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
export function registerAiTests({ test, db, rows, one, asRole, expectDatabaseError, ids, fixture }) {
  const user = ids.adminA
  const h = fixture.householdA
  let conversation, run, step, ent
  const trusted = operation => asRole('service_role', null, operation)
  const entitlements = () => one('select public.ai_entitlements($1) as value', [user]).then(r => r.value)
  const start = (request = randomUUID(), model = 'gpt-5.6-luna') => one('select public.ai_start_run($1,$2,$3,$4,$5) as value', [user, conversation, request, model, 'Help me plan']).then(r => r.value)
  const reserve = (stepId, amount, wallet = false, ordinal = 0, cap = 10000000) => rows('select public.ai_reserve($1,$2,$3,$4,$5,$6,$7,$8)', [user, run, stepId, ordinal, amount, wallet, { version:'fixture' }, cap])
  const settle = (stepId, actual) => rows('select public.ai_settle($1,$2,$3,$4)', [stepId,actual,{ input_tokens:10,output_tokens:10 },'response_fixture'])
  test('AI ledgers and private conversations reject anonymous and household-peer access', async () => {
    ent = await trusted(entitlements)
    assert.equal(ent.tier,'base'); assert.equal(ent.weekly,350000); assert.equal(ent.monthly,1000000)
    conversation = (await asRole('authenticated',user,()=>one("insert into public.ai_conversations(household_id,focus) values($1,'finance') returning id",[h]))).id
    await asRole('authenticated',ids.memberA,async()=> {
      assert.deepEqual(await rows('select * from public.ai_conversations where id=$1',[conversation]),[])
      await expectDatabaseError(()=>rows('select public.ai_entitlements($1)',[user]),/permission denied/i)
      for (const table of ['ai_accounts','ai_periods','ai_grants','ai_runs','ai_steps','ai_ledger','ai_proposals','ai_messages','ai_attachments','ai_billing_events']) {
        await expectDatabaseError(()=>rows(`delete from public.${table}`),/permission denied/i)
      }
    })
    await expectDatabaseError(()=>asRole('authenticated',user,()=>rows('insert into public.ai_conversations(household_id) values($1)',[fixture.householdB])),/row-level security/i)
    await expectDatabaseError(()=>asRole('anon',null,()=>rows('select * from public.ai_conversations')),/permission denied/i)
  })
  test('AI run admission is idempotent and permits one active run across all households', async () => {
    const request = randomUUID()
    await trusted(async()=> {
      await expectDatabaseError(()=>start(randomUUID(),'gpt-6-astra'),/PLAN_MODEL_DENIED/)
      const first=await start(request); run=first.run.id
      assert.equal(first.created,true)
      const replay=await start(request); assert.equal(replay.created,false); assert.equal(replay.run.id,run)
      await expectDatabaseError(()=>start(),/RUN_IN_PROGRESS/)
      assert.equal((await one('select count(*)::int as n from public.ai_messages where run_id=$1',[run])).n,1)
    })
  })
  test('concurrent reservations cannot overspend; settlement returns unused amounts exactly once', async () => {
    step=randomUUID()
    await trusted(async()=> {
      const results=await Promise.allSettled([reserve(step,200000),reserve(randomUUID(),200000,false,1)])
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
      assert.match(results.find(r=>r.status==='rejected').reason.message,/WEEKLY_LIMIT/)
      assert.equal((await entitlements()).weekly,150000)
      await settle(step,100000); await settle(step,100000)
      assert.equal((await entitlements()).weekly,250000)
      assert.equal((await one('select used from public.ai_global_periods')).used,100000)
      await expectDatabaseError(()=>reserve(randomUUID(),1,false,1,100000),/GLOBAL_LIMIT/)
      await expectDatabaseError(()=>reserve(step,100,false,0),/STEP_ALREADY_RESERVED/)
    })
  })
  test('purchased credits need opt-in, grant replay is harmless, refunds are attributed', async () => {
    const payment = randomUUID()
    const grant = event => rows('select public.ai_billing_apply($1,$2,$3,2000000,null,null,null,null,null,1,false)',[event,user,payment])
    await trusted(async()=> {
      await grant('evt_1'); await grant('evt_1'); await grant('evt_2')
      assert.equal((await entitlements()).wallet,2000000)
      await expectDatabaseError(()=>reserve(randomUUID(),300000,false,1),/WEEKLY_LIMIT/)
      const next=randomUUID(); await reserve(next,300000,true,1)
      assert.equal((await entitlements()).wallet,1950000)
      await settle(next,280000)
      const e=await entitlements(); assert.equal(e.weekly,0); assert.equal(e.wallet,1970000)
      await rows('select public.ai_billing_apply($1,$2,$3,0,null,null,null,null,null,2,true)',['evt_refund',user,payment])
      assert.equal((await entitlements()).wallet,0)
      assert.equal((await one('select review_required from public.ai_grants where source=$1',[payment])).review_required,true)
    })
  })
  test('late settlement charges original periods and cancellation blocks subsequent steps', async () => {
    await trusted(async()=> {
      await db.query('update public.ai_periods set allowance=5000000 where user_id=$1',[user])
      // A paid tier supplies allowance for this fixture without resetting week usage.
      await db.query("update public.ai_accounts set tier='premium',paid_start=now()-interval '1 day',paid_end=now()+interval '29 days' where user_id=$1",[user])
      const next=randomUUID(); await reserve(next,100000,false,2)
      const before=await one('select week_id,month_id from public.ai_steps where id=$1',[next])
      await db.query("update public.ai_periods set starts=starts-interval '7 days',ends=ends-interval '7 days' where id=$1",[before.week_id])
      const fresh=await entitlements(); assert.notEqual(fresh.weekId,before.week_id)
      await settle(next,50000)
      assert.equal((await entitlements()).weekly,2000000)
      await db.query('update public.ai_runs set cancel_requested=true where id=$1',[run])
      await expectDatabaseError(()=>reserve(randomUUID(),100,false,3),/RUN_CANCELLED/)
      await db.query("update public.ai_runs set state='completed' where id=$1",[run])
    })
  })
  test('AI proposals require owner confirmation, reject stale versions, and apply idempotently', async () => {
    const profile=await one('select * from public.financial_profiles where household_id=$1 and user_id=$2',[h,user])
    const proposed={ ...profile.plan, income:profile.plan.income+100 }
    const proposal=(await one('insert into public.ai_proposals(conversation_id,expected_version,before_plan,plan) values($1,$2,$3,$4) returning id',[conversation,profile.version,profile.plan,proposed])).id
    await expectDatabaseError(()=>asRole('authenticated',ids.memberA,()=>rows('select public.ai_apply_proposal($1)',[proposal])),/NOT_FOUND/)
    await asRole('authenticated',user,async()=> {
      const saved=await one('select * from public.ai_apply_proposal($1)',[proposal]); assert.equal(saved.plan.income,proposed.income)
      const replay=await one('select * from public.ai_apply_proposal($1)',[proposal]); assert.equal(replay.version,saved.version)
      await expectDatabaseError(()=>rows('select public.save_financial_profile_checked($1,$2,$3)',[h,profile.plan,profile.version]),/PROFILE_CONFLICT/)
    })
    const stale=(await one('insert into public.ai_proposals(conversation_id,expected_version,before_plan,plan) values($1,$2,$3,$4) returning id',[conversation,profile.version,profile.plan,proposed])).id
    await expectDatabaseError(()=>asRole('authenticated',user,()=>rows('select public.ai_apply_proposal($1)',[stale])),/PROFILE_CONFLICT/)
    const current=await one('select * from public.financial_profiles where household_id=$1 and user_id=$2',[h,user])
    const next={...current.plan,income:current.plan.income+1}
    const modern=(await one('insert into public.ai_proposals(conversation_id,expected_version,before_plan,plan) values($1,$2,$3,$4) returning id',[conversation,current.version,current.plan,next])).id
    await asRole('authenticated',user,async()=> {
      const receipt=(await one('select public.ai_execute_action_proposal_with_preference($1,1,$2,false) as value',[modern,randomUUID()])).value
      assert.equal(receipt.actionType,'finance.update_profile')
    })
  })
  test('new action execution defaults off while reviewed Finance remains available', async () => {
    const payload={title:'Gate check',date:'2026-09-27',minutes:10,details:'',source_plan:null}
    const id=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state) values($1,'fitness.create_workout',$2,'{}') returning id",[conversation,payload]))).id
    await asRole('authenticated',user,async()=> {
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_with_preference($1,1,$2,false)',[id,randomUUID()]),/WRITES_DISABLED/)
    })
    assert.equal((await one('select count(*)::int n from public.fitness_entries where id=$1',[id])).n,0)
  })
  test('AI action preferences default to review and remain household scoped', async () => {
    await trusted(()=>rows('update public.ai_runtime_policy set action_writes_enabled=true'))
    await asRole('authenticated',user,async()=> {
      assert.equal((await one('select public.ai_action_preference($1,null) as value',[h])).value.confirmRoutine,true)
      assert.equal((await one('select public.ai_action_preference($1,false) as value',[h])).value.confirmRoutine,false)
    })
    await expectDatabaseError(()=>asRole('authenticated',ids.outsider,()=>rows('select public.ai_action_preference($1,false)',[h])),/NOT_FOUND/)
  })
  test('automatic actions require an unchanged opt-out snapshot and routine policy', async () => {
    const pref=await asRole('authenticated',user,()=>one('select public.ai_action_preference($1,false) as value',[h]).then(r=>r.value))
    const payload={title:'Auto walk',date:'2026-09-27',minutes:20,details:'',source_plan:null}
    const make=()=>trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required,automatic_eligible,preference_updated_at) values($1,'fitness.create_workout',$2,'{}',false,true,$3) returning id",[conversation,payload,pref.updatedAt]).then(r=>r.id))
    const disabled=await make()
    await asRole('authenticated',user,()=>expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_auto($1,1,$2,$3)',[disabled,randomUUID(),pref.updatedAt]),/AUTOMATIC_ACTIONS_DISABLED/))
    await trusted(()=>rows('update public.ai_runtime_policy set automatic_actions_enabled=true'))
    const exact=await make()
    await asRole('authenticated',user,async()=> {
      const receipt=(await one('select public.ai_execute_action_proposal_auto($1,1,$2,$3) as value',[exact,randomUUID(),pref.updatedAt])).value
      assert.equal(receipt.actionType,'fitness.create_workout')
    })
    const changed=await make()
    await asRole('authenticated',user,()=>one('select public.ai_action_preference($1,true) as value',[h]))
    await asRole('authenticated',user,()=>expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_auto($1,1,$2,$3)',[changed,randomUUID(),pref.updatedAt]),/REVIEW_REQUIRED/))
    const fresh=await asRole('authenticated',user,()=>one('select public.ai_action_preference($1,false) as value',[h]).then(r=>r.value))
    const edited=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required,automatic_eligible,preference_updated_at) values($1,'fitness.create_workout',$2,'{}',false,true,$3) returning id",[conversation,payload,fresh.updatedAt]))).id
    await asRole('authenticated',user,async()=> {
      await one('select * from public.ai_update_action_proposal($1,1,$2)',[edited,{...payload,minutes:25}])
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_auto($1,2,$2,$3)',[edited,randomUUID(),fresh.updatedAt]),/REVIEW_REQUIRED/)
    })
    for (const state of ['expired','cancelled']) {
      const id=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required,automatic_eligible,preference_updated_at) values($1,'fitness.create_workout',$2,'{}',false,true,$3) returning id",[conversation,payload,fresh.updatedAt]))).id
      if (state==='expired') await trusted(()=>rows("update public.ai_proposals set expires_at=now()-interval '1 second' where id=$1",[id]))
      else await asRole('authenticated',user,()=>one('select * from public.ai_cancel_action_proposal($1,1)',[id]))
      await asRole('authenticated',user,()=>expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_auto($1,1,$2,$3)',[id,randomUUID(),fresh.updatedAt]),/PROPOSAL_UNAVAILABLE/))
    }
    const finance=await trusted(()=>one("select id from public.ai_proposals where conversation_id=$1 and action_type='finance.update_profile' order by expires_at desc limit 1",[conversation]).then(r=>r.id))
    await asRole('authenticated',user,()=>expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_auto($1,1,$2,$3)',[finance,randomUUID(),fresh.updatedAt]),/REVIEW_REQUIRED|PROPOSAL_CONFLICT/))
  })
  test('typed Fitness actions bind editable revisions and exact execution receipts', async () => {
    const payload={title:'Evening walk',date:'2026-09-27',minutes:30,details:'Neighborhood loop',source_plan:null}
    const id=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required) values($1,'fitness.create_workout',$2,'{}',true) returning id",[conversation,payload]))).id
    const another=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state) values($1,'fitness.create_workout',$2,'{}') returning id",[conversation,payload]))).id
    await asRole('authenticated',user,async()=> {
      const edited=await one('select * from public.ai_update_action_proposal($1,1,$2)',[id,{...payload,minutes:35}])
      assert.equal(edited.revision,2)
      await expectDatabaseError(()=>rows('select public.ai_update_action_proposal($1,2,$2)',[id,{...payload,minutes:35,unexpected:true}]),/INVALID_ACTION/)
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_with_preference($1,1,$2,false)',[id,randomUUID()]),/PROPOSAL_CONFLICT/)
      const request=randomUUID()
      const receipt=(await one('select public.ai_execute_action_proposal_with_preference($1,2,$2,true) as value',[id,request])).value
      assert.equal(receipt.actionType,'fitness.create_workout'); assert.equal(receipt.result.minutes,35)
      await one('select public.ai_action_preference($1,true) as value',[h])
      const replay=(await one('select public.ai_execute_action_proposal_with_preference($1,2,$2,true) as value',[id,request])).value
      assert.deepEqual(replay,receipt)
      assert.equal((await one('select public.ai_action_preference($1,null) as value',[h])).value.confirmRoutine,true)
      const secondRequest=(await one('select public.ai_execute_action_proposal_with_preference($1,2,$2,false) as value',[id,randomUUID()])).value
      assert.deepEqual(secondRequest,receipt)
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal($1,2,$2)',[id,randomUUID()]),/permission denied/i)
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_with_preference($1,1,$2,true)',[another,request]),/REQUEST_REUSED/)
    })
    assert.equal((await one('select count(*)::int n from public.fitness_entries where id=$1',[id])).n,1)
  })
  test('typed Home create and Notes append use existing validated domain writes', async () => {
    await asRole('authenticated',user,()=>rows("select public.mutate_home($1,$2,'settings',$3)",[h,randomUUID(),{version:0,timezone:'UTC',currency:'USD'}]))
    const homePayload={title:'Replace filter',due_date:'2026-10-01',location:'Hall',instructions:'Use MERV 11',item_id:null,assignee:null}
    const home=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state) values($1,'home.create_task',$2,'{}') returning id",[conversation,homePayload]))).id
    const noteId=randomUUID(); const firstBlock=randomUUID()
    await asRole('authenticated',user,()=>one('select * from public.create_household_note($1,$2,$3,$4)',[h,noteId,firstBlock,'Packing']))
    const formatting = { text: 'Packing', kind: 'heading1', inline: [{ text: 'Packing', bold: true }] }
    await asRole('authenticated',user,()=>one('select public.mutate_household_note($1,$2,$3,$4,$5,$6::jsonb)',[noteId,randomUUID(),'edit',1,firstBlock,JSON.stringify(formatting)]))
    const notePayload={note_id:noteId,expected_revision:2,kind:'check',text:'Passport',block_id:null}
    const note=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,expected_version) values($1,'notes.append_block',$2,'{}',1) returning id",[conversation,notePayload]))).id
    await asRole('authenticated',user,async()=> {
      await expectDatabaseError(()=>rows('select public.ai_update_action_proposal($1,1,$2)',[note,{...notePayload,note_id:randomUUID()}]),/ACTION_TARGET_IMMUTABLE/)
      await one('select public.ai_execute_action_proposal_with_preference($1,1,$2,false) as value',[home,randomUUID()])
      await one('select public.ai_execute_action_proposal_with_preference($1,1,$2,false) as value',[note,randomUUID()])
    })
    assert.equal((await one('select count(*)::int n from public.home_plans where title=$1',['Replace filter'])).n,1)
    const saved=await one('select blocks from public.household_notes where id=$1',[noteId])
    assert.deepEqual(saved.blocks[0].inline, formatting.inline)
    assert.equal(saved.blocks[0].kind, 'heading1')
    assert.equal(saved.blocks.at(-1).text,'Passport'); assert.equal(saved.blocks.at(-1).kind,'check')
    await trusted(async()=> {
      await db.query('delete from public.home_plans where household_id=$1',[h])
      await db.query('delete from public.home_mutation_receipts where household_id=$1',[h])
      await db.query('delete from public.home_settings where household_id=$1',[h])
      await db.query('delete from public.household_notes where id=$1',[noteId])
    })
  })
  test('Life Inbox proposals stay personal, reviewed, validated, and idempotent', async () => {
    const payload={title:'Call the dentist',details:'Ask about Tuesday',scheduled_date:null,scheduled_time:null,timezone:'America/Chicago',estimated_minutes:10}
    const id=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required,automatic_eligible) values($1,'life.create_inbox',$2,'{}',true,false) returning id",[conversation,payload]))).id
    const unsafe=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,review_required,automatic_eligible) values($1,'life.create_inbox',$2,'{}',false,true) returning id",[conversation,{...payload,title:'Unsafe'}]))).id
    await asRole('authenticated',user,async()=> {
      await expectDatabaseError(()=>rows('select public.ai_execute_life_inbox_proposal($1,1,$2)',[unsafe,randomUUID()]),/REVIEW_REQUIRED/)
      await expectDatabaseError(()=>rows('select * from public.ai_update_action_proposal($1,1,$2)',[id,{...payload,visibility:'household'}]),/INVALID_ACTION/)
      const edited=await one('select * from public.ai_update_action_proposal($1,1,$2)',[id,{...payload,title:'Call pediatric dentist'}])
      assert.equal(edited.revision,2); assert.equal(edited.review_required,true); assert.equal(edited.automatic_eligible,false)
      const request=randomUUID()
      const receipt=(await one('select public.ai_execute_life_inbox_proposal($1,2,$2) as value',[id,request])).value
      assert.equal(receipt.actionType,'life.create_inbox'); assert.equal(receipt.result.visibility,'personal'); assert.equal(receipt.result.owner_id,user)
      const replay=(await one('select public.ai_execute_life_inbox_proposal($1,2,$2) as value',[id,request])).value
      assert.deepEqual(replay,receipt)
    })
    const saved=await one('select * from public.life_inbox_items where id=$1',[id])
    assert.equal(saved.title,'Call pediatric dentist'); assert.equal(saved.owner_id,user); assert.equal(saved.visibility,'personal')
  })
  test('Notes actions cannot cross the proposal household even for dual-household members', async () => {
    const otherNote=randomUUID()
    await asRole('authenticated',ids.adminB,()=>one('select * from public.create_household_note($1,$2,$3,$4)',[fixture.householdB,otherNote,randomUUID(),'Other household']))
    await trusted(async()=> {
      await db.query('insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false)',[fixture.householdB,user])
      await db.query('insert into public.household_member_roles(household_id,user_id,role_id) values($1,$2,$3)',[fixture.householdB,user,fixture.roleB])
    })
    const payload={note_id:otherNote,expected_revision:1,kind:'text',text:'Must stay isolated',block_id:null}
    const id=(await trusted(()=>one("insert into public.ai_proposals(conversation_id,action_type,payload,before_state,expected_version) values($1,'notes.append_block',$2,'{}',1) returning id",[conversation,payload]))).id
    await asRole('authenticated',user,()=>expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_with_preference($1,1,$2,false)',[id,randomUUID()]),/ACTION_TARGET_UNAVAILABLE/))
    assert.equal((await one('select revision from public.household_notes where id=$1',[otherNote])).revision,1)
    await trusted(async()=> {
      await db.query('delete from public.household_member_roles where household_id=$1 and user_id=$2',[fixture.householdB,user])
      await db.query('delete from public.household_members where household_id=$1 and user_id=$2',[fixture.householdB,user])
      await db.query('delete from public.household_notes where id=$1',[otherNote])
    })
  })
  test('receipt access is revoked with membership and restored retries stay bound', async () => {
    const receipt=await one('select proposal_id,request_id,proposal_revision from public.ai_action_receipts where user_id=$1 order by created_at desc limit 1',[user])
    await trusted(async()=> {
      await db.query('delete from public.household_member_roles where household_id=$1 and user_id=$2',[h,user])
      await db.query('delete from public.household_members where household_id=$1 and user_id=$2',[h,user])
    })
    await asRole('authenticated',user,async()=> {
      assert.deepEqual(await rows('select * from public.ai_action_receipts where proposal_id=$1',[receipt.proposal_id]),[])
      await expectDatabaseError(()=>rows('select public.ai_execute_action_proposal_with_preference($1,$2,$3,false)',[receipt.proposal_id,receipt.proposal_revision,receipt.request_id]),/NOT_FOUND/)
    })
    await trusted(async()=> {
      await db.query('insert into public.household_members(household_id,user_id,is_admin) values($1,$2,true)',[h,user])
      await db.query('insert into public.household_member_roles(household_id,user_id,role_id) values($1,$2,$3)',[h,user,fixture.roleA])
    })
  })
  test('deleting a conversation removes content and attachments while preserving usage audit', async()=> {
    await trusted(()=>rows("select public.ai_upload($1,$2,'notes.txt','text/plain',5,'hello')",[user,conversation]))
    await asRole('authenticated',user,()=>rows('select public.ai_delete_conversation($1)',[conversation]))
    for(const table of ['ai_messages','ai_proposals','ai_attachments']) assert.equal((await one(`select count(*)::int as n from public.${table} where conversation_id=$1`,[conversation])).n,0)
    assert.equal((await one('select count(*)::int as n from public.ai_steps where run_id=$1',[run])).n,3)
    await asRole('authenticated',user,async()=> { assert.deepEqual(await rows('select * from public.ai_conversations where id=$1',[conversation]),[]) })
  })
  test('upgrading during a response carries and settles the original reservation without resetting usage', async()=> {
    const u=ids.adminB; const hh=fixture.householdB
    const c=(await asRole('authenticated',u,()=>one('insert into public.ai_conversations(household_id) values($1) returning id',[hh]))).id
    const request=randomUUID(); const s=randomUUID()
    await trusted(async()=> {
      const r=(await one('select public.ai_start_run($1,$2,$3,$4,$5) as v',[u,c,request,'gpt-5.6-luna','fixture'])).v.run.id
      await rows('select public.ai_reserve($1,$2,$3,0,200000,false,$4,10000000)',[u,r,s,{}])
      await rows("select public.ai_billing_apply('evt_upgrade',$1,'invoice_upgrade',0,'premium',now(),now()+interval '1 month','customer_fixture','sub_fixture',100,false)",[u])
      const before=(await one('select public.ai_entitlements($1) as e',[u])).e
      assert.equal(before.monthly,4800000); assert.equal(before.weekly,1800000)
      await settle(s,100000)
      const after=(await one('select public.ai_entitlements($1) as e',[u])).e
      assert.equal(after.monthly,4900000); assert.equal(after.weekly,1900000)
      await rows("select public.ai_billing_apply('evt_old',$1,'old_invoice',0,'max',now(),now()+interval '1 month','customer_fixture','sub_fixture',50,false)",[u])
      assert.equal((await one('select public.ai_entitlements($1) as e',[u])).e.tier,'premium')
      await db.query('update public.ai_periods set used=allowance-20 where id=$1',[after.monthId])
      await expectDatabaseError(()=>rows('select public.ai_reserve($1,$2,$3,1,21,false,$4,10000000)',[u,r,randomUUID(),{}]),/MONTHLY_LIMIT/)
    })
  })
  test('Base monthly boundaries retain a signup day of 31 without short-month drift', async()=> {
    const u=ids.outsider
    await db.query("update public.profiles set created_at='2026-01-31T08:15:00Z' where id=$1",[u])
    const e=await trusted(()=>one('select public.ai_entitlements($1) as e',[u]).then(r=>r.e))
    const now=new Date(); const end=new Date(e.monthEnd)
    assert.ok(end>now)
    assert.equal(end.getUTCDate(),new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate())
    assert.equal(end.getUTCHours(),8); assert.equal(end.getUTCMinutes(),15)
  })
  test('pilot denies paid models and caps even a misconfigured gateway at $50', async()=> {
    conversation = (await asRole('authenticated',user,()=>one('insert into public.ai_conversations(household_id) values($1) returning id',[h]))).id
    await trusted(async()=> {
      await expectDatabaseError(()=>start(randomUUID(),'gpt-6-astra'),/PLAN_MODEL_DENIED/)
      run=(await start()).run.id
      const g=await one('select * from public.ai_global_periods order by starts desc limit 1')
      await db.query('update public.ai_global_periods set used=50000000-held-10 where starts=$1',[g.starts])
      await expectDatabaseError(()=>reserve(randomUUID(),11,false,0,1000000000),/GLOBAL_LIMIT/)
      await db.query('update public.ai_global_periods set used=$1 where starts=$2',[g.used,g.starts])
      await expectDatabaseError(()=>rows('select public.ai_start_run_internal($1,$2,$3,$4,$5)',[user,conversation,randomUUID(),'gpt-6-astra','no bypass']),/permission denied/)
    })
    await expectDatabaseError(()=>asRole('authenticated',user,()=>rows('update public.ai_runtime_policy set enabled=false')),/permission denied/)
  })
  test('unknown response recovery restores user credits once while retaining global cost', async()=> {
    step=randomUUID()
    await trusted(async()=> {
      const before=await entitlements()
      const g=await one('select * from public.ai_global_periods order by starts desc limit 1')
      await reserve(step,10000)
      await db.query("update public.ai_runs set state='uncertain',created_at=now()-interval '20 minutes' where id=$1",[run])
      await rows('select public.ai_maintenance()')
      await rows('select public.ai_maintenance()')
      assert.equal((await entitlements()).weekly,before.weekly)
      assert.equal((await one('select used from public.ai_global_periods where starts=$1',[g.starts])).used,g.used+10000)
      assert.equal((await one('select state from public.ai_runs where id=$1',[run])).state,'failed')
      assert.equal((await one('select count(*)::int as n from public.ai_operational_alerts where source=$1',[step])).n,1)
      assert.equal((await one('select state from public.ai_steps where id=$1',[step])).state,'settled')
    })
  })
  test('chat history lifecycle, search, category locks, expiry and cleanup are authoritative', async()=> {
    const c1=(await asRole('authenticated',user,()=>one("insert into public.ai_conversations(household_id,focus,title) values($1,'home','Replace furnace filter') returning id",[h]))).id
    const c2=(await asRole('authenticated',user,()=>one("insert into public.ai_conversations(household_id,focus,title) values($1,'finance','Retirement plan') returning id",[h]))).id
    await trusted(async()=>{
      await db.query("insert into public.ai_messages(conversation_id,role,content,created_at) values($1,'user','budget search needle',now()-interval '5 days'),($2,'user','home upkeep',now()-interval '4 days')",[c2,c1])
    })
    await asRole('authenticated',user,async()=>{
      await expectDatabaseError(()=>rows("select public.ai_mutate_conversation($1,'category','anything')",[c1]),/INVALID_CATEGORY/)
      await rows("select public.ai_mutate_conversation($1,'category','home')",[c1]); let changed=await one('select * from public.ai_conversations where id=$1',[c1])
      assert.equal(changed.category,'home'); assert.equal(changed.category_locked,true)
      await rows("select public.ai_mutate_conversation($1,'favorite',null)",[c1]); changed=await one('select * from public.ai_conversations where id=$1',[c1])
      assert.equal(changed.favorite,true); assert.equal(changed.archived_at,null); assert.equal(changed.expires_at,null)
      await rows("select public.ai_mutate_conversation($1,'archive',null)",[c1]); changed=await one('select * from public.ai_conversations where id=$1',[c1])
      assert.ok(changed.archived_at); assert.equal(changed.favorite,true)
      const search=await rows("select * from public.ai_conversation_summaries($1,'active','needle',null,false,null,null,null,25)",[h])
      assert.equal(search.length,1); assert.equal(search[0].id,c2); assert.equal(search[0].matched_state,'active')
      const page=await rows("select * from public.ai_conversation_messages($1,null,null,1)",[c2]); assert.equal(page.length,1)
    })
    await asRole('authenticated',ids.memberA,async()=>{
      assert.deepEqual(await rows("select * from public.ai_conversation_summaries($1,'active','needle',null,false,null,null,null,25)",[h]),[])
      await expectDatabaseError(()=>rows("select public.ai_mutate_conversation($1,'archive',null)",[c2]),/NOT_FOUND/)
    })
    await trusted(async()=>{
      await db.query("update public.ai_conversations set favorite=false,archived_at=null,last_activity_at=now()-interval '91 days',expires_at=now()-interval '1 day',legacy_grace_until=now()-interval '1 second' where id=$1",[c2])
      await rows('select public.ai_maintenance()'); await rows('select public.ai_maintenance()')
      assert.ok((await one('select deleted_at,content_deleted_at from public.ai_conversations where id=$1',[c2])).deleted_at)
      assert.equal((await one('select count(*)::int n from public.ai_messages where conversation_id=$1',[c2])).n,0)
      assert.equal((await one('select deleted_at from public.ai_conversations where id=$1',[c1])).deleted_at,null)
    })
  })
}
