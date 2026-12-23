import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function registerLifeTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  const mutate = async (actor, household, request, operation, data) =>
    asRole(
      "authenticated",
      actor,
      async () =>
        (
          await one("select public.mutate_life($1,$2,$3,$4::jsonb) as result", [
            household,
            request,
            operation,
            JSON.stringify(data),
          ])
        ).result,
    );

  const saveCapacity = async (
    actor,
    household,
    request,
    expected,
    maxItems,
    maxMinutes,
  ) =>
    asRole(
      "authenticated",
      actor,
      async () =>
        (
          await one(
            "select public.save_life_daily_capacity($1,$2,$3,$4,$5) as result",
            [household, request, expected, maxItems, maxMinutes],
          )
        ).result,
    );

  const inboxValue = (id, changes = {}) => ({
    id,
    version: 0,
    title: "Call the dentist",
    details: "",
    visibility: "personal",
    visibility_confirmed: false,
    date: null,
    time: null,
    timezone: "America/Chicago",
    estimated_minutes: null,
    assignee_id: null,
    ...changes,
  });

  const routineValue = (id, changes = {}) => ({
    id,
    version: 0,
    title: "Morning reset",
    visibility: "personal",
    visibility_confirmed: false,
    timezone: "America/Chicago",
    estimated_minutes: 10,
    recurrence: { kind: "daily" },
    steps: [
      { id: "calendar", title: "Check calendar" },
      { id: "bag", title: "Pack essentials" },
    ],
    archived: false,
    ...changes,
  });

  let privateInbox;
  let sharedInbox;

  test("life: personal rows are owner-only, household rows are readable, and browser writes stay revoked", async () => {
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing",
      [fixture.householdA, ids.memberA],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing",
      [fixture.householdA, ids.outsider],
    );
    const privateId = randomUUID();
    privateInbox = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "inbox_save",
      inboxValue(privateId),
    );
    const sharedId = randomUUID();
    sharedInbox = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "inbox_save",
      inboxValue(sharedId, {
        title: "Replace air filter",
        visibility: "household",
        visibility_confirmed: true,
        assignee_id: ids.adminA,
      }),
    );
    assert.equal(privateInbox.owner_id, ids.memberA);
    await asRole("authenticated", ids.adminA, async () => {
      assert.equal(
        (
          await rows("select id from public.life_inbox_items where id=$1", [
            privateId,
          ])
        ).length,
        0,
      );
      assert.equal(
        (
          await rows("select id from public.life_inbox_items where id=$1", [
            sharedId,
          ])
        ).length,
        1,
      );
      await expectDatabaseError(
        () =>
          db.query(
            "update public.life_inbox_items set title='Admin overwrite' where id=$1",
            [sharedId],
          ),
        /permission denied/i,
      );
      await expectDatabaseError(
        () =>
          mutate(ids.adminA, fixture.householdA, randomUUID(), "inbox_state", {
            id: privateId,
            version: 1,
            state: "complete",
          }),
        /unavailable/i,
      );
      for (const table of [
        "life_inbox_items",
        "life_item_preferences",
        "life_daily_capacity",
        "life_reminders",
        "life_routines",
        "life_routine_runs",
        "life_request_receipts",
      ]) {
        for (const privilege of ["INSERT", "UPDATE", "DELETE"]) {
          assert.equal(
            (
              await one(
                "select has_table_privilege('authenticated',$1,$2) allowed",
                [`public.${table}`, privilege],
              )
            ).allowed,
            false,
          );
        }
      }
    });
    await asRole("authenticated", ids.outsider, async () => {
      assert.equal(
        (
          await rows("select id from public.life_inbox_items where id=$1", [
            privateId,
          ])
        ).length,
        0,
      );
      assert.equal(
        (
          await rows("select id from public.life_inbox_items where id=$1", [
            sharedId,
          ])
        ).length,
        1,
      );
      await expectDatabaseError(
        () =>
          mutate(
            ids.outsider,
            fixture.householdA,
            randomUUID(),
            "inbox_state",
            { id: sharedId, version: 1, state: "complete" },
          ),
        /unavailable/i,
      );
    });
    await asRole("authenticated", ids.adminB, async () => {
      assert.equal(
        (
          await rows(
            "select id from public.life_inbox_items where id in ($1,$2)",
            [privateId, sharedId],
          )
        ).length,
        0,
      );
      await expectDatabaseError(
        () =>
          mutate(
            ids.adminB,
            fixture.householdA,
            randomUUID(),
            "inbox_save",
            inboxValue(randomUUID()),
          ),
        /membership/i,
      );
    });
    await asRole("anon", null, async () => {
      await expectDatabaseError(
        () => rows("select * from public.life_inbox_items"),
        /permission denied/i,
      );
      await expectDatabaseError(
        () =>
          rows("select public.mutate_life($1,$2,$3,$4::jsonb)", [
            fixture.householdA,
            randomUUID(),
            "inbox_save",
            "{}",
          ]),
        /permission denied/i,
      );
    });
  });

  test("life: exact retry is stable while conflicting requests and stale versions fail", async () => {
    const id = randomUUID();
    const request = randomUUID();
    const value = inboxValue(id, { title: "Return library book" });
    const created = await mutate(
      ids.memberA,
      fixture.householdA,
      request,
      "inbox_save",
      value,
    );
    const replay = await mutate(
      ids.memberA,
      fixture.householdA,
      request,
      "inbox_save",
      value,
    );
    assert.deepEqual(replay, created);
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_inbox_items where id=$1",
          [id],
        )
      ).count,
      1,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_request_receipts where owner_id=$1 and request_id=$2",
          [ids.memberA, request],
        )
      ).count,
      1,
    );
    await expectDatabaseError(
      () =>
        mutate(ids.memberA, fixture.householdA, request, "inbox_state", {
          id,
          version: 1,
          state: "complete",
        }),
      /REQUEST_REUSED/,
    );
    const updated = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "inbox_save",
      { ...value, version: 1, title: "Return both books" },
    );
    assert.equal(updated.version, 2);
    await expectDatabaseError(
      () =>
        mutate(ids.memberA, fixture.householdA, randomUUID(), "inbox_state", {
          id,
          version: 1,
          state: "complete",
        }),
      /CONFLICT/,
    );
  });

  test("life: daily capacity is owner-only, bounded, versioned, and idempotent", async () => {
    const request = randomUUID();
    const created = await saveCapacity(
      ids.memberA,
      fixture.householdA,
      request,
      0,
      3,
      90,
    );
    assert.equal(created.max_items, 3);
    assert.equal(created.max_minutes, 90);
    assert.deepEqual(
      await saveCapacity(ids.memberA, fixture.householdA, request, 0, 3, 90),
      created,
    );
    await expectDatabaseError(
      () => saveCapacity(ids.memberA, fixture.householdA, request, 0, 4, 90),
      /REQUEST_REUSED/,
    );
    await expectDatabaseError(
      () =>
        saveCapacity(ids.memberA, fixture.householdA, randomUUID(), 0, 4, 90),
      /CONFLICT/,
    );
    const updated = await saveCapacity(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      1,
      null,
      120,
    );
    assert.equal(updated.version, 2);
    await asRole("authenticated", ids.adminA, async () => {
      assert.equal(
        (
          await rows(
            "select * from public.life_daily_capacity where owner_id=$1",
            [ids.memberA],
          )
        ).length,
        0,
      );
    });
    await expectDatabaseError(
      () =>
        saveCapacity(ids.memberA, fixture.householdA, randomUUID(), 2, 101, 90),
      /INVALID_CAPACITY/,
    );
    await expectDatabaseError(
      () =>
        saveCapacity(ids.adminB, fixture.householdA, randomUUID(), 0, 3, 90),
      /ACTIVE_MEMBERSHIP_REQUIRED/,
    );
  });

  test("life: visibility, assignee, timezone, source, recurrence, content, and count inputs are bounded", async () => {
    const invalidInbox = [
      inboxValue(randomUUID(), { title: " " }),
      inboxValue(randomUUID(), { details: "x".repeat(5001) }),
      inboxValue(randomUUID(), { timezone: "Moon/Base" }),
      inboxValue(randomUUID(), {
        visibility: "household",
        visibility_confirmed: false,
      }),
      inboxValue(randomUUID(), {
        visibility: "household",
        visibility_confirmed: true,
        assignee_id: ids.adminB,
      }),
      inboxValue(randomUUID(), { date: null, time: "08:00" }),
      inboxValue(randomUUID(), { estimated_minutes: 1441 }),
    ];
    for (const value of invalidInbox) {
      await expectDatabaseError(
        () =>
          mutate(
            ids.memberA,
            fixture.householdA,
            randomUUID(),
            "inbox_save",
            value,
          ),
        /INVALID|constraint/i,
      );
    }
    const invalidRoutines = [
      routineValue(randomUUID(), {
        visibility: "household",
        visibility_confirmed: false,
      }),
      routineValue(randomUUID(), { timezone: "Moon/Base" }),
      routineValue(randomUUID(), { recurrence: { kind: "monthly" } }),
      routineValue(randomUUID(), {
        recurrence: { kind: "weekly", days: [1, 1] },
      }),
      routineValue(randomUUID(), { steps: [] }),
      routineValue(randomUUID(), {
        steps: [
          { id: "same", title: "One" },
          { id: "same", title: "Two" },
        ],
      }),
    ];
    for (const value of invalidRoutines) {
      await expectDatabaseError(
        () =>
          mutate(
            ids.memberA,
            fixture.householdA,
            randomUUID(),
            "routine_save",
            value,
          ),
        /INVALID|DUPLICATE/i,
      );
    }
    await expectDatabaseError(
      () =>
        mutate(ids.memberA, fixture.householdA, randomUUID(), "recovery", {
          action: "waiting",
          today: "2026-09-27",
          items: Array.from({ length: 101 }, (_, index) => ({
            source: "inbox",
            source_id: `${index}`,
          })),
        }),
      /INVALID_RECOVERY/,
    );
  });

  test("life: Health references and untrusted source text are rejected without title leakage", async () => {
    const secret = "Private oncology appointment title";
    let caught;
    try {
      await mutate(
        ids.memberA,
        fixture.householdA,
        randomUUID(),
        "reminder_schedule",
        {
          id: randomUUID(),
          version: 0,
          source: "health",
          source_id: secret,
          due_at: new Date().toISOString(),
          timezone: "America/Chicago",
        },
      );
    } catch (error) {
      caught = error;
    }
    assert.ok(caught);
    assert.match(String(caught.message), /SOURCE_UNAVAILABLE/);
    assert.doesNotMatch(String(caught.message), new RegExp(secret, "i"));
    const columns = await rows(
      "select column_name from information_schema.columns where table_schema='public' and table_name in ('life_item_preferences','life_reminders')",
    );
    assert.equal(
      columns.some((column) =>
        /title|detail|content/i.test(column.column_name),
      ),
      false,
    );
  });

  test("life: reminders snooze and clear atomically with access and optimistic versions", async () => {
    const reminderId = randomUUID();
    const due = new Date(Date.now() - 60_000).toISOString();
    const scheduled = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "reminder_schedule",
      {
        id: reminderId,
        version: 0,
        source: "inbox",
        source_id: privateInbox.id,
        due_at: due,
        timezone: "America/Chicago",
      },
    );
    assert.equal(scheduled.state, "due");
    const snoozeRequest = randomUUID();
    const snoozeData = {
      id: reminderId,
      version: 1,
      due_at: new Date(Date.now() + 600_000).toISOString(),
      timezone: "America/Chicago",
    };
    const snoozed = await mutate(
      ids.memberA,
      fixture.householdA,
      snoozeRequest,
      "reminder_snooze",
      snoozeData,
    );
    assert.equal(snoozed.state, "scheduled");
    assert.deepEqual(
      await mutate(
        ids.memberA,
        fixture.householdA,
        snoozeRequest,
        "reminder_snooze",
        snoozeData,
      ),
      snoozed,
    );
    await expectDatabaseError(
      () =>
        mutate(
          ids.memberA,
          fixture.householdA,
          randomUUID(),
          "reminder_clear",
          { id: reminderId, version: 1 },
        ),
      /CONFLICT/,
    );
    const cleared = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "reminder_clear",
      { id: reminderId, version: 2 },
    );
    assert.equal(cleared.state, "cleared");
    await asRole("authenticated", ids.adminA, async () =>
      assert.equal(
        (
          await rows("select id from public.life_reminders where id=$1", [
            reminderId,
          ])
        ).length,
        0,
      ),
    );
  });

  test("life: recovery is an atomic bounded batch and does not partially save rejected sources", async () => {
    const second = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "inbox_save",
      inboxValue(randomUUID(), { title: "Send the form" }),
    );
    const before = (
      await one(
        "select count(*)::integer count from public.life_item_preferences where owner_id=$1",
        [ids.memberA],
      )
    ).count;
    const request = randomUUID();
    const data = {
      action: "waiting",
      today: "2026-09-27",
      items: [
        { source: "inbox", source_id: privateInbox.id, version: 0 },
        { source: "inbox", source_id: second.id, version: 0 },
      ],
    };
    const result = await mutate(
      ids.memberA,
      fixture.householdA,
      request,
      "recovery",
      data,
    );
    assert.deepEqual(result, { action: "waiting", affected: 2 });
    assert.deepEqual(
      await mutate(ids.memberA, fixture.householdA, request, "recovery", data),
      result,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_item_preferences where owner_id=$1",
          [ids.memberA],
        )
      ).count,
      before + 2,
    );
    const failedRequest = randomUUID();
    await expectDatabaseError(
      () =>
        mutate(ids.memberA, fixture.householdA, failedRequest, "recovery", {
          ...data,
          items: [
            ...data.items.map((item) => ({ ...item, version: 1 })),
            { source: "health", source_id: randomUUID(), version: 0 },
          ],
        }),
      /SOURCE_UNAVAILABLE/,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_item_preferences where owner_id=$1",
          [ids.memberA],
        )
      ).count,
      before + 2,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_request_receipts where request_id=$1",
          [failedRequest],
        )
      ).count,
      0,
    );
  });

  test("life: routine generation and completion are idempotent, copied, and versioned", async () => {
    const routineId = randomUUID();
    const routine = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "routine_save",
      routineValue(routineId),
    );
    assert.equal(routine.version, 1);
    const runId = randomUUID();
    const run = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "routine_run_ensure",
      {
        id: runId,
        routine_id: routineId,
        routine_version: 1,
        local_date: "2026-09-27",
      },
    );
    assert.equal(run.steps.length, 2);
    const sameRun = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "routine_run_ensure",
      {
        id: randomUUID(),
        routine_id: routineId,
        routine_version: 1,
        local_date: "2026-09-27",
      },
    );
    assert.equal(sameRun.id, runId);
    const completedStep = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "routine_run_step",
      {
        id: runId,
        version: 1,
        step_id: "calendar",
        completed: true,
      },
    );
    assert.equal(
      completedStep.steps.find((step) => step.id === "calendar").completed,
      true,
    );
    await expectDatabaseError(
      () =>
        mutate(
          ids.memberA,
          fixture.householdA,
          randomUUID(),
          "routine_run_step",
          { id: runId, version: 1, step_id: "bag", completed: true },
        ),
      /CONFLICT/,
    );
    const completed = await mutate(
      ids.memberA,
      fixture.householdA,
      randomUUID(),
      "routine_run_state",
      { id: runId, version: 2, state: "complete" },
    );
    assert.equal(completed.state, "complete");
    assert.equal(
      completed.steps.every((step) => step.completed),
      true,
    );
  });

  test("life: membership loss revokes access, deletes personal state, and clears shared assignments", async () => {
    const adminShared = await mutate(
      ids.adminA,
      fixture.householdA,
      randomUUID(),
      "inbox_save",
      inboxValue(randomUUID(), {
        title: "Household handoff",
        visibility: "household",
        visibility_confirmed: true,
        assignee_id: ids.memberA,
      }),
    );
    assert.equal(adminShared.assignee_id, ids.memberA);
    await db.query(
      "delete from public.household_members where household_id=$1 and user_id=$2",
      [fixture.householdA, ids.memberA],
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_inbox_items where owner_id=$1",
          [ids.memberA],
        )
      ).count,
      0,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_request_receipts where owner_id=$1",
          [ids.memberA],
        )
      ).count,
      0,
    );
    assert.equal(
      (
        await one(
          "select assignee_id from public.life_inbox_items where id=$1",
          [adminShared.id],
        )
      ).assignee_id,
      null,
    );
    await asRole("authenticated", ids.memberA, async () => {
      assert.equal(
        (
          await rows("select id from public.life_inbox_items where id=$1", [
            adminShared.id,
          ])
        ).length,
        0,
      );
      await expectDatabaseError(
        () =>
          mutate(
            ids.memberA,
            fixture.householdA,
            randomUUID(),
            "inbox_save",
            inboxValue(randomUUID()),
          ),
        /membership/i,
      );
    });
  });

  test("life: account and household deletion preserve last-admin checks and cascade planning data", async () => {
    const owner = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const member = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,'life-owner@example.test','{\"display_name\":\"Life Owner\"}'),($2,'life-member@example.test','{\"display_name\":\"Life Member\"}')",
      [owner, member],
    );
    const household = (
      await one("select id from public.households where created_by=$1", [owner])
    ).id;
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false)",
      [household, member],
    );
    const item = await mutate(
      owner,
      household,
      randomUUID(),
      "inbox_save",
      inboxValue(randomUUID(), { title: "Transfer before leaving" }),
    );
    await expectDatabaseError(
      () =>
        asRole("authenticated", owner, () =>
          rows("select public.delete_account('DELETE MY ACCOUNT')"),
        ),
      /ACCOUNT_TRANSFER_REQUIRED/,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_inbox_items where id=$1",
          [item.id],
        )
      ).count,
      1,
    );
    await asRole("authenticated", owner, () =>
      rows("select public.set_member_admin($1,$2,true)", [household, member]),
    );
    await asRole("authenticated", owner, () =>
      rows("select public.delete_account('DELETE MY ACCOUNT')"),
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_inbox_items where id=$1",
          [item.id],
        )
      ).count,
      0,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_request_receipts where owner_id=$1",
          [owner],
        )
      ).count,
      0,
    );

    await db.query("delete from public.households where id=$1", [household]);
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_inbox_items where household_id=$1",
          [household],
        )
      ).count,
      0,
    );
    assert.equal(
      (
        await one(
          "select count(*)::integer count from public.life_routines where household_id=$1",
          [household],
        )
      ).count,
      0,
    );
  });
}
