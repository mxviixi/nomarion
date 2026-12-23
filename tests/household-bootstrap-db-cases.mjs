import assert from "node:assert/strict";

export function registerHouseholdBootstrapTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  test("household bootstrap is authenticated and returns one selected household context", async () => {
    await expectDatabaseError(
      () =>
        asRole("anon", null, () =>
          rows("select public.get_household_bootstrap(null)"),
        ),
      /permission denied/i,
    );
    const result = await asRole("authenticated", ids.adminB, () =>
      one("select public.get_household_bootstrap($1) as value", [
        fixture.householdB,
      ]),
    );
    const value = result.value;
    assert.equal(value.current_household_id, fixture.householdB);
    assert.deepEqual(
      value.households.map((household) => household.id),
      [fixture.householdB],
    );
    assert.deepEqual(
      value.members.map((member) => member.user_id),
      [ids.adminB],
    );
    assert.ok(
      value.roles.every((role) => role.household_id === fixture.householdB),
    );
    assert.ok(value.roles.some((role) => role.apps.includes("home")));
    assert.ok(
      value.assignments.some((assignment) => assignment.user_id === ids.adminB),
    );
  });

  test("household bootstrap never exposes a requested cross-household context", async () => {
    const result = await asRole("authenticated", ids.adminB, () =>
      one("select public.get_household_bootstrap($1) as value", [
        fixture.householdA,
      ]),
    );
    const value = result.value;
    assert.equal(value.current_household_id, fixture.householdB);
    assert.ok(
      value.households.every(
        (household) => household.id !== fixture.householdA,
      ),
    );
    assert.ok(
      value.members.every(
        (member) => member.household_id !== fixture.householdA,
      ),
    );
    assert.ok(
      value.roles.every((role) => role.household_id !== fixture.householdA),
    );
  });

  test("household bootstrap returns empty arrays when an account has no memberships", async () => {
    const emptyUser = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    await db.query(
      `insert into auth.users(id,email,raw_user_meta_data)
       values($1,'bootstrap-empty@example.test','{"display_name":"Bootstrap Empty"}'::jsonb)`,
      [emptyUser],
    );
    await db.query("delete from public.households where created_by=$1", [
      emptyUser,
    ]);
    const result = await asRole("authenticated", emptyUser, () =>
      one("select public.get_household_bootstrap(null) as value"),
    );
    assert.deepEqual(result.value, {
      households: [],
      current_household_id: null,
      members: [],
      roles: [],
      assignments: [],
    });
  });
}
