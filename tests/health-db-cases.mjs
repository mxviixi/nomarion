import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function registerHealthTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  let profile;
  const call = (
    actor,
    household,
    profileId,
    operation,
    data,
    request = randomUUID(),
  ) =>
    asRole("authenticated", actor, () =>
      one("select public.mutate_health($1,$2,$3,$4,$5::jsonb) as result", [
        household,
        profileId,
        request,
        operation,
        JSON.stringify(data),
      ]),
    ).then((row) => row.result);
  const exportProfile = (actor, household, profileId) =>
    asRole("authenticated", actor, () =>
      one("select public.export_health($1,$2) as result", [
        household,
        profileId,
      ]),
    ).then((row) => row.result);

  test("health: adult consent is required and direct writes are denied", async () => {
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing",
      [fixture.householdA, ids.memberA],
    );
    await db.query(
      "insert into public.household_member_roles(household_id,user_id,role_id) values($1,$2,$3) on conflict do nothing",
      [fixture.householdA, ids.memberA, fixture.roleA],
    );
    await expectDatabaseError(
      () =>
        call(ids.memberA, fixture.householdA, null, "profile_create", {
          display_name: "Member A",
          timezone: "UTC",
          consent_version: "health-v1",
          adult_confirmed: false,
        }),
      /ADULT_CONSENT_REQUIRED/,
    );
    profile = await call(
      ids.memberA,
      fixture.householdA,
      null,
      "profile_create",
      {
        display_name: "Member A",
        timezone: "UTC",
        consent_version: "health-v1",
        adult_confirmed: true,
      },
    );
    await expectDatabaseError(
      () =>
        asRole("authenticated", ids.memberA, () =>
          rows(
            "insert into public.health_observations(profile_id,kind,value_primary,unit,observed_at,created_by) values($1,'weight',150,'lb',now(),$2)",
            [profile.id, ids.memberA],
          ),
        ),
      /permission denied/i,
    );
    await expectDatabaseError(
      () =>
        asRole("anon", null, () =>
          rows("select public.load_health($1,$2)", [
            fixture.householdA,
            profile.id,
          ]),
        ),
      /permission denied/i,
    );
  });

  test("health: household administrators have no implicit access and grants are exact", async () => {
    await asRole("authenticated", ids.adminA, async () => {
      assert.deepEqual(
        await rows("select id from public.health_profiles where id=$1", [
          profile.id,
        ]),
        [],
      );
      await expectDatabaseError(
        () =>
          rows("select public.load_health($1,$2)", [
            fixture.householdA,
            profile.id,
          ]),
        /ACCESS_DENIED/,
      );
    });
    await expectDatabaseError(
      () =>
        call(ids.memberA, fixture.householdA, profile.id, "grant_set", {
          grantee_id: ids.adminB,
          permission: "view",
        }),
      /INVALID_GRANTEE/,
    );
    await call(ids.memberA, fixture.householdA, profile.id, "grant_set", {
      grantee_id: ids.adminA,
      permission: "view",
    });
    await asRole("authenticated", ids.adminA, async () => {
      const loaded = await one("select public.load_health($1,$2) as data", [
        fixture.householdA,
        profile.id,
      ]);
      assert.equal(loaded.data.profiles.length, 1);
    });
    await expectDatabaseError(
      () =>
        call(ids.adminA, fixture.householdA, profile.id, "observation_save", {
          kind: "weight",
          value_primary: 150,
          unit: "lb",
          observed_at: new Date().toISOString(),
        }),
      /ACCESS_DENIED/,
    );
  });

  test("health: typed writes validate units, permissions, versions, and retries", async () => {
    await call(ids.memberA, fixture.householdA, profile.id, "grant_set", {
      grantee_id: ids.adminA,
      permission: "manage",
    });
    await expectDatabaseError(
      () =>
        call(ids.adminA, fixture.householdA, profile.id, "observation_save", {
          kind: "blood_pressure",
          value_primary: 118,
          unit: "bpm",
          observed_at: new Date().toISOString(),
        }),
      /INVALID_OBSERVATION|INVALID_UNIT/,
    );
    const request = randomUUID();
    const input = {
      kind: "blood_pressure",
      value_primary: 118,
      value_secondary: 76,
      unit: "mmHg",
      source: "manual",
      observed_at: new Date().toISOString(),
    };
    const first = await call(
      ids.adminA,
      fixture.householdA,
      profile.id,
      "observation_save",
      input,
      request,
    );
    const replay = await call(
      ids.adminA,
      fixture.householdA,
      profile.id,
      "observation_save",
      input,
      request,
    );
    assert.deepEqual(replay, first);
    await expectDatabaseError(
      () =>
        call(
          ids.adminA,
          fixture.householdA,
          profile.id,
          "observation_save",
          { ...input, value_primary: 120 },
          request,
        ),
      /REQUEST_REUSED/,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.health_observations where profile_id=$1",
          [profile.id],
        )
      ).count,
      1,
    );
  });

  test("health: guided entry dismissal is owner-only, persistent and retry-safe", async () => {
    for (const actor of [ids.adminA, ids.adminB, ids.outsider]) {
      await expectDatabaseError(
        () => call(actor, fixture.householdA, profile.id, "guide_seen", {}),
        /OWNER_REQUIRED|ACCESS_DENIED/,
      );
    }
    await expectDatabaseError(
      () =>
        asRole("authenticated", ids.memberA, () =>
          rows(
            "update public.health_profiles set guided_entry_seen_at=now() where id=$1",
            [profile.id],
          ),
        ),
      /permission denied/i,
    );
    const request = randomUUID();
    const first = await call(
      ids.memberA,
      fixture.householdA,
      profile.id,
      "guide_seen",
      {},
      request,
    );
    const before = await one(
      "select guided_entry_seen_at,version from public.health_profiles where id=$1",
      [profile.id],
    );
    assert.ok(before.guided_entry_seen_at);
    assert.deepEqual(
      await call(
        ids.memberA,
        fixture.householdA,
        profile.id,
        "guide_seen",
        {},
        request,
      ),
      first,
    );
    await call(ids.memberA, fixture.householdA, profile.id, "guide_seen", {});
    assert.deepEqual(
      await one(
        "select guided_entry_seen_at,version from public.health_profiles where id=$1",
        [profile.id],
      ),
      before,
    );
    await asRole("authenticated", ids.memberA, async () => {
      const loaded = await one("select public.load_health($1,$2) as data", [
        fixture.householdA,
        profile.id,
      ]);
      assert.ok(loaded.data.profiles[0].guided_entry_seen_at);
    });
  });

  test("health: revocation and household departure end sharing without deleting owner records", async () => {
    await call(ids.memberA, fixture.householdA, profile.id, "grant_revoke", {
      grantee_id: ids.adminA,
    });
    await asRole("authenticated", ids.adminA, async () => {
      assert.deepEqual(
        await rows(
          "select id from public.health_observations where profile_id=$1",
          [profile.id],
        ),
        [],
      );
      await expectDatabaseError(
        () =>
          rows("select public.load_health($1,$2)", [
            fixture.householdA,
            profile.id,
          ]),
        /ACCESS_DENIED/,
      );
    });
    await call(ids.memberA, fixture.householdA, profile.id, "grant_set", {
      grantee_id: ids.adminA,
      permission: "view",
    });
    await db.query(
      "delete from public.household_members where household_id=$1 and user_id=$2",
      [fixture.householdA, ids.memberA],
    );
    await asRole("authenticated", ids.adminA, async () => {
      assert.deepEqual(
        await rows(
          "select id from public.health_observations where profile_id=$1",
          [profile.id],
        ),
        [],
      );
    });
    const personal = (
      await one("select id from public.households where created_by=$1", [
        ids.memberA,
      ])
    ).id;
    await asRole("authenticated", ids.memberA, async () => {
      const loaded = await one("select public.load_health($1,$2) as data", [
        personal,
        profile.id,
      ]);
      assert.equal(loaded.data.observations.length, 1);
    });
    await expectDatabaseError(
      () => exportProfile(ids.adminA, fixture.householdA, profile.id),
      /OWNER_REQUIRED|ACCESS_DENIED/,
    );
    const exported = await exportProfile(ids.memberA, personal, profile.id);
    assert.equal(exported.observations.length, 1);
    assert.equal(exported.profile.owner_id, ids.memberA);
    await expectDatabaseError(
      () =>
        asRole("authenticated", ids.memberA, () =>
          one("select public.delete_health_profile($1,$2,$3)", [
            personal,
            profile.id,
            "delete",
          ]),
        ),
      /ACCESS_DENIED/,
    );
    await asRole("authenticated", ids.memberA, () =>
      one("select public.delete_health_profile($1,$2,$3)", [
        personal,
        profile.id,
        "DELETE MY HEALTH PROFILE",
      ]),
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.health_profiles where id=$1",
          [profile.id],
        )
      ).count,
      0,
    );
  });
}
