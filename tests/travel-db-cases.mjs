import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export function registerTravelTests({ test, db, rows, one, asRole, expectDatabaseError, ids, fixture }) {
  const base = () => ({ title: 'Lisbon', start_date: '2026-10-12', end_date: '2026-10-17', timezone: 'Europe/Lisbon', shared: false, participant_ids: [ids.memberA], itinerary: [], packing: [], archived: false });
  const save = async (id, version = 0, changes = {}, household = fixture.householdA) => (await one('select public.save_travel_trip($1,$2,$3,$4::jsonb) as result', [household, id, version, JSON.stringify({ ...base(), ...changes })])).result;
  let trip;
  test('travel: private owner read, household boundaries, anonymous denial and RPC-only writes', async () => {
    await db.query('insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing', [fixture.householdA, ids.memberA]);
    trip = await asRole('authenticated', ids.memberA, () => save(randomUUID()));
    for (const actor of [ids.adminA, ids.adminB, ids.outsider]) await asRole('authenticated', actor, async () => {
      assert.equal((await rows('select * from public.travel_trips where id=$1', [trip.id])).length, 0);
      await expectDatabaseError(() => save(trip.id, 1), /membership|unavailable/i);
    });
    await asRole('authenticated', ids.memberA, async () => {
      assert.equal((await rows('select * from public.travel_trips where id=$1', [trip.id])).length, 1);
      await expectDatabaseError(() => db.query('update public.travel_trips set shared=true where id=$1', [trip.id]), /permission denied/i);
      await expectDatabaseError(() => save(randomUUID(), 0, {}, fixture.householdB), /membership/i);
    });
    await asRole('anon', null, async () => {
      await expectDatabaseError(() => rows('select * from public.travel_trips'), /permission denied/i);
      await expectDatabaseError(() => save(randomUUID()), /permission denied/i);
    });
  });
  test('travel: explicit sharing grants household read only, revocation removes access', async () => {
    trip = await asRole('authenticated', ids.memberA, () => save(trip.id, 1, { shared: true, participant_ids: [ids.adminA, ids.memberA] }));
    await asRole('authenticated', ids.adminA, async () => {
      assert.equal((await rows('select * from public.travel_trips where id=$1', [trip.id])).length, 1);
      await expectDatabaseError(() => save(trip.id, 2, { title: 'Admin overwrite' }), /unavailable/i);
    });
    await asRole('authenticated', ids.adminB, async () => assert.equal((await rows('select * from public.travel_trips where id=$1', [trip.id])).length, 0));
    trip = await asRole('authenticated', ids.memberA, () => save(trip.id, 2));
    await asRole('authenticated', ids.adminA, async () => assert.equal((await rows('select * from public.travel_trips where id=$1', [trip.id])).length, 0));
  });
  test('travel: exact retry succeeds without duplication and stale edits cannot overwrite', async () => {
    await asRole('authenticated', ids.memberA, async () => {
      assert.equal((await save(trip.id, 2)).version, 3);
      await expectDatabaseError(() => save(trip.id, 2, { title: 'Stale' }), /conflict/i);
      const id = randomUUID();
      assert.equal((await save(id)).version, 1);
      assert.equal((await save(id)).version, 1);
      assert.equal((await rows('select * from public.travel_trips where id=$1', [id])).length, 1);
    });
  });
  test('travel: validates dates, time zones, travelers, item shapes and trip bounds', async () => {
    await asRole('authenticated', ids.memberA, async () => {
      const item = { id: 'one', title: 'Flight', date: '2026-10-12', time: '10:30', kind: 'flight', details: '' };
      for (const changes of [{title:' '}, {end_date:null}, {end_date:'2026-10-11'}, {timezone:'Moon/Base'}, {participant_ids:[ids.adminB]}, {itinerary:[{...item,date:'2026-10-18'}]}, {itinerary:[{...item,time:'25:00'}]}, {itinerary:[{...item,details:3}]}, {itinerary:[item,item]}, {packing:[{id:'x',title:'Bag',checked:'yes'}]}]) {
        await expectDatabaseError(() => save(randomUUID(),0,changes), /constraint|invalid|traveler|duplicate/i);
      }
      const draft = await save(randomUUID(),0,{start_date:null,end_date:null});
      assert.equal(draft.start_date,null);
      const full = await save(randomUUID(),0,{itinerary:[item],packing:[{id:'bag',title:'Bag',checked:false}]});
      assert.equal(full.itinerary[0].title,'Flight');
    });
  });
  test('travel: leaving household revokes reads and removes owned trip records', async () => {
    const shared = await asRole('authenticated', ids.adminA, () => save(randomUUID(),0,{shared:true,participant_ids:[ids.adminA]}));
    await db.query('delete from public.household_members where household_id=$1 and user_id=$2',[fixture.householdA,ids.memberA]);
    assert.equal((await rows('select * from public.travel_trips where id=$1',[trip.id])).length,0);
    await asRole('authenticated',ids.memberA,async () => {
      assert.equal((await rows('select * from public.travel_trips where id=$1',[shared.id])).length,0);
      await expectDatabaseError(() => save(randomUUID()), /membership/i);
    });
  });
}
