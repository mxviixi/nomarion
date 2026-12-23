import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export function registerFitnessTests({ test, db, rows, one, asRole, expectDatabaseError, ids, fixture }) {
  const value = { kind: 'plan', title: 'Strength', date: '2026-09-15', minutes: 30, details: 'Squats 3 × 10', target: 10, current: 0, unit: 'workouts', source_plan: null };
  const save = async (id, version = 0, changes = {}, household = fixture.householdA) => (await one('select public.save_fitness_entry($1,$2,$3,$4::jsonb) as result', [household, id, version, JSON.stringify({ ...value, ...changes })])).result;
  const remove = (id, version = 1) => db.query('select public.delete_fitness_entry($1,$2,$3)', [fixture.householdA,id,version]);
  let plan;
  test('fitness: private owner records, active membership and no direct writes', async () => {
    await db.query('insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing', [fixture.householdA, ids.memberA]);
    plan = await asRole('authenticated', ids.memberA, () => save(randomUUID()));
    assert.equal(plan.owner_id, ids.memberA);
    for (const actor of [ids.adminA, ids.adminB, ids.outsider]) {
      await asRole('authenticated', actor, async () => {
        assert.equal((await rows('select * from public.fitness_entries where id=$1',[plan.id])).length,0);
        await expectDatabaseError(() => save(plan.id,1), /membership|required|unavailable/i);
        await expectDatabaseError(() => remove(plan.id), /membership|required|unavailable/i);
      });
    }
    await asRole('authenticated', ids.memberA, async () => {
      await expectDatabaseError(() => save(randomUUID(),0,{},fixture.householdB), /membership/i);
      await expectDatabaseError(() => db.query('update public.fitness_entries set title=$1 where id=$2',['No',plan.id]), /permission denied/i);
    });
    await asRole('anon', null, async () => {
      await expectDatabaseError(() => rows('select * from public.fitness_entries'), /permission denied/i);
      await expectDatabaseError(() => save(randomUUID()), /permission denied/i);
    });
  });
  test('fitness: exact retries are idempotent and stale edits/deletes fail', async () => {
    await asRole('authenticated', ids.memberA, async () => {
      assert.equal((await save(plan.id)).version,1);
      assert.equal((await save(plan.id,1,{ title: 'Updated' })).version,2);
      assert.equal((await save(plan.id,1,{ title: 'Updated' })).version,2);
      await expectDatabaseError(() => save(plan.id,1,{ title: 'Stale edit' }), /conflict/i);
      await expectDatabaseError(() => remove(plan.id,1), /conflict/i);
      await expectDatabaseError(() => save(plan.id,2,{ kind: 'goal' }), /type cannot change/i);
    });
  });
  test('fitness: validates values and source plan ownership; plan deletion retains workout', async () => {
    await asRole('authenticated', ids.memberA, async () => {
      for (const changes of [{title:' '}, {minutes:0}, {minutes:1441}, {target:0}, {current:-1}, {unit:''}, {date:'not a date'}, {kind:'unknown'}, {details:'a'.repeat(5001)}]) {
        await expectDatabaseError(() => save(randomUUID(),0,changes), /constraint|invalid/i);
      }
      const workout = await save(randomUUID(),0,{ kind:'workout', source_plan:plan.id });
      assert.equal(workout.source_plan,plan.id);
      await remove(plan.id,2);
      assert.equal((await one('select * from public.fitness_entries where id=$1',[workout.id])).source_plan,null);
      await remove(workout.id);
      await remove(workout.id);
    });
    const otherPlan = await asRole('authenticated',ids.adminA,() => save(randomUUID()));
    await asRole('authenticated',ids.memberA,() => expectDatabaseError(() => save(randomUUID(),0,{kind:'workout',source_plan:otherPlan.id}), /Plan unavailable/i));
  });
  test('fitness: membership removal cascades personal records and role registry accepts Fitness', async () => {
    const entry = await asRole('authenticated',ids.memberA,() => save(randomUUID(),0,{kind:'goal'}));
    await db.query('delete from public.household_members where household_id=$1 and user_id=$2',[fixture.householdA,ids.memberA]);
    assert.equal((await rows('select * from public.fitness_entries where id=$1',[entry.id])).length,0);
    await asRole('authenticated',ids.memberA,() => expectDatabaseError(() => save(randomUUID()), /membership/i));
    await asRole('authenticated',ids.adminA,async () => {
      const role = await one("select public.create_household_role($1,'Fitness test',array['fitness']) as id",[fixture.householdA]);
      await db.query("select public.update_household_role($1,'Fitness test',array['fitness','home'])",[role.id]);
      assert.equal((await rows('select * from public.household_role_apps where role_id=$1',[role.id])).length,2);
      await db.query('select public.delete_household_role($1)',[role.id]);
      const household = await one("select public.create_household('Fitness registry test') as id");
      assert.equal((await rows("select a.* from public.household_role_apps a join public.household_roles r on r.id=a.role_id where r.household_id=$1 and a.app_id='fitness'",[household.id])).length,1);
    });
  });
}
