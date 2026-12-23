import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function registerRecurringFinanceTests({
  test,
  db,
  one,
  rows,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  const { householdA: h, householdB: other } = fixture;
  const { memberA: owner, adminA: peer, adminB: outside } = ids;
  const as = (user, op) => asRole("authenticated", user, op);
  const item = {
    name: "Example",
    kind: "Expense",
    category: "Utilities",
    cents: 1900,
    interval: { unit: "months", every: 1 },
    start: "2026-01-31",
    paused: false,
  };
  const id = randomUUID();
  const read = async (actor, household = h) =>
    (
      await one("select public.recurring_finance_snapshot($1,$2) as data", [
        household,
        actor,
      ])
    ).data;
  const change = async (
    actor,
    key,
    version,
    details,
    household = h,
    remove = false,
  ) =>
    (
      await one(
        "select public.change_recurring_transaction($1,$2,$3,$4,$5,$6::jsonb) as data",
        [
          household,
          actor,
          key,
          version,
          remove,
          details == null ? null : JSON.stringify(details),
        ],
      )
    ).data;
  const seen = () =>
    rows("select * from public.recurring_transactions where household_id=$1", [
      h,
    ]);
  test("recurring: authenticated membership, shared reads and no direct writes", async () => {
    for (const op of [() => read(owner), () => change(owner, id, 0, item)])
      await expectDatabaseError(
        () => asRole("anon", null, op),
        /permission denied/i,
      );
    await as(owner, async () => {
      assert.deepEqual((await read(owner)).items, []);
      const result = await change(owner, id, 0, item);
      assert.equal(result.viewerId, owner);
      assert.equal(result.householdId, h);
      assert.deepEqual(result.items, [
        { ...item, ownerId: owner, id, version: 1 },
      ]);
      assert.equal(result.members.find((m) => m.id === owner).income, null);
      for (const sql of [
        "delete from public.recurring_transactions",
        "update public.recurring_transactions set version=42",
        "insert into public.recurring_transactions default values",
      ])
        await expectDatabaseError(() => rows(sql), /permission denied/i);
    });
    await as(peer, async () => {
      assert.equal((await seen()).length, 1);
      assert.equal((await read(peer)).items[0].ownerId, owner);
      await expectDatabaseError(
        () => change(owner, id, 1, item),
        /account changed/i,
      );
      await expectDatabaseError(
        () => change(peer, id, 1, item),
        /SCHEDULE_CONFLICT/,
      );
      await expectDatabaseError(
        () => change(peer, id, 1, null, h, true),
        /SCHEDULE_CONFLICT/,
      );
      await expectDatabaseError(
        () => change(peer, id, 0, item),
        /SCHEDULE_CONFLICT/,
      );
    });
    await as(outside, async () => {
      assert.deepEqual(await seen(), []);
      assert.deepEqual((await read(outside, other)).items, []);
      await expectDatabaseError(() => read(outside), /membership required/i);
      await expectDatabaseError(
        () => change(outside, id, 0, item),
        /membership required/i,
      );
      await expectDatabaseError(
        () => change(outside, id, 1, null, h, true),
        /membership required/i,
      );
    });
  });
  test("recurring: retries are idempotent, stale edits/deletes fail and deleted amounts cannot reappear", () =>
    as(owner, async () => {
      const paused = { ...item, paused: true };
      assert.equal((await change(owner, id, 0, item)).items.length, 1);
      await expectDatabaseError(
        () => change(owner, id, 0, paused),
        /SCHEDULE_CONFLICT/,
      );
      assert.equal((await change(owner, id, 1, paused)).items[0].version, 2);
      assert.equal((await change(owner, id, 1, paused)).items[0].version, 2);
      await expectDatabaseError(
        () => change(owner, id, 1, item),
        /SCHEDULE_CONFLICT/,
      );
      await expectDatabaseError(
        () => change(owner, id, 1, null, h, true),
        /SCHEDULE_CONFLICT/,
      );
      assert.deepEqual((await change(owner, id, 2, null, h, true)).items, []);
      assert.deepEqual((await change(owner, id, 2, null, h, true)).items, []);
      await expectDatabaseError(
        () => change(owner, id, 0, item),
        /SCHEDULE_CONFLICT/,
      );
      await expectDatabaseError(
        () => change(owner, id, 3, item),
        /SCHEDULE_CONFLICT/,
      );
      assert.deepEqual(await seen(), []);
    }));
  test("recurring: rejects invalid money, dates, intervals, forged ownership and malformed requests", () =>
    as(owner, async () => {
      for (const patch of [
        { cents: -1 },
        { cents: null },
        { cents: 0 },
        { cents: 1.1 },
        { cents: "10" },
        { cents: 10000000000 },
        { category: "Invalid" },
        { kind: null },
        { kind: "Transfer" },
        { name: "  " },
        { name: "x".repeat(81) },
        { paused: 0 },
        { paused: null },
        { user_id: peer },
        { ownerId: peer },
        { version: 2 },
        { start: "2026-02-29" },
        { start: "1899-12-31" },
        { end: "2201-01-01" },
        { end: "2026-01-01" },
        { end: null },
        { interval: null },
        { interval: {} },
        { interval: { unit: "days", every: 0 } },
        { interval: { unit: "weeks", every: "1" } },
        { interval: { unit: "months", every: 1.5 } },
        { interval: { unit: "years", every: 1000 } },
        { interval: { unit: "twiceMonthly", every: 1 } },
        { interval: { unit: "twiceMonthly" }, end: "2026-01-31" },
      ])
        await expectDatabaseError(
          () => change(owner, randomUUID(), 0, { ...item, ...patch }),
          /invalid recurring transaction/i,
        );
      for (const [v, d, remove] of [
        [null, item, false],
        [-1, item, false],
        [0, null, false],
        [0, null, true],
        [1, item, true],
        [0, item, null],
      ])
        await expectDatabaseError(
          () => change(owner, randomUUID(), v, d, h, remove),
          /invalid recurring transaction/i,
        );
      assert.deepEqual(await seen(), []);
    }));
  test("recurring: saved plan figures stay separate and membership loss clears schedules and access", async () => {
    const user = ids.outsider;
    await db.query(
      "insert into public.household_members(household_id,user_id) values ($1,$2)",
      [h, user],
    );
    try {
      await as(user, async () => {
        const plan = {
          age: 35,
          retirementAge: 60,
          income: 5000,
          spending: 2000,
          cash: 10000,
          reserveMonths: 6,
          investments: 100000,
          contribution: 1000,
          retirementSpending: 24000,
          partTimeIncome: 0,
          returnRate: 7,
          inflation: 2.5,
          withdrawalRate: 4,
          leanSpending: 20000,
          fatSpending: 30000,
        };
        await rows(
          "select public.save_financial_profile_checked($1,$2::jsonb,0)",
          [h, JSON.stringify(plan)],
        );
        const result = await change(user, randomUUID(), 0, {
          ...item,
          interval: { unit: "twiceMonthly" },
          end: "2026-02-01",
        });
        assert.equal(result.items.length, 1);
        const budget = result.members.find((m) => m.id === user);
        assert.equal(budget.income, 5000);
        assert.equal(budget.spending, 2000);
        assert.deepEqual(
          (
            await one(
              "select plan from public.financial_profiles where household_id=$1 and user_id=$2",
              [h, user],
            )
          ).plan,
          plan,
        );
      });
    } finally {
      await db.query(
        "delete from public.household_members where household_id=$1 and user_id=$2",
        [h, user],
      );
    }
    await as(user, async () => {
      await expectDatabaseError(() => read(user), /membership required/i);
      await expectDatabaseError(
        () => change(user, randomUUID(), 0, item),
        /membership required/i,
      );
    });
    assert.deepEqual((await as(peer, () => read(peer))).items, []);
    assert.deepEqual(
      await rows(
        "select * from public.recurring_transactions where user_id=$1",
        [user],
      ),
      [],
    );
  });

  test("recurring: deleting an account clears its schedule and retry keys while preserving the household", async () => {
    const user = randomUUID();
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values ($1,'recurring-delete@example.test','{}'::jsonb)",
      [user],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id) values ($1,$2)",
      [h, user],
    );
    const key = randomUUID();
    await as(user, async () => {
      await change(user, key, 0, item);
      await change(user, key, 1, null, h, true);
      await change(user, randomUUID(), 0, item);
    });
    const before = await rows(
      "select details from public.recurring_transactions where user_id=$1",
      [user],
    );
    assert.equal(before.length, 2);
    assert.equal(before.filter((row) => row.details === null).length, 1);
    await as(user, () =>
      rows("select public.delete_account('DELETE MY ACCOUNT')"),
    );
    assert.deepEqual(
      await rows(
        "select * from public.recurring_transactions where user_id=$1",
        [user],
      ),
      [],
    );
    assert.deepEqual((await as(peer, () => read(peer))).items, []);
  });
}
