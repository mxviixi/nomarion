import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export function registerHomeTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  const call = async (
    op,
    data,
    request = randomUUID(),
    household = fixture.householdA,
  ) =>
    (
      await one("select public.mutate_home($1,$2,$3,$4::jsonb) as result", [
        household,
        request,
        op,
        JSON.stringify(data),
      ])
    ).result;
  const member = (work) => asRole("authenticated", ids.memberA, work);
  const getItem = (id) =>
    one("select * from public.home_items where id=$1", [id]);
  const getPlan = (id) =>
    one("select * from public.home_plans where id=$1", [id]);
  const occurrence = (id) =>
    one(
      "select * from public.home_occurrences where plan_id=$1 and status='open'",
      [id],
    );
  const itemInput = {
    kind: "supply",
    name: "Filter",
    unit: "each",
    balance: 2,
    minimum: 1,
    target: 3,
  };
  const planInput = {
    kind: "maintenance",
    title: "Replace filter",
    repeat_unit: "months",
    repeat_every: 3,
    repeat_mode: "completion",
    due_date: "2026-01-31",
  };
  let supply, asset, plan;
  test("home: all members can configure Home; anonymous, foreign households and direct writes are denied", async () => {
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing",
      [fixture.householdA, ids.memberA],
    );
    await member(async () => {
      await call("settings", {
        version: 0,
        timezone: "America/Chicago",
        currency: "USD",
      });
      supply = (await call("item_save", itemInput)).id;
      asset = (
        await call("item_save", { kind: "thing", name: "HVAC", unit: "each" })
      ).id;
    });
    for (const t of [
      "home_settings",
      "home_items",
      "home_plans",
      "home_plan_supplies",
      "home_occurrences",
      "home_events",
      "home_stock_movements",
      "home_mutation_receipts",
    ]) {
      await member(() =>
        expectDatabaseError(
          () => rows(`delete from public.${t}`),
          /permission denied/,
        ),
      );
      await asRole("authenticated", ids.adminB, async () =>
        assert.deepEqual(
          await rows(`select * from public.${t} where household_id=$1`, [
            fixture.householdA,
          ]),
          [],
        ),
      );
      await asRole("anon", null, () =>
        expectDatabaseError(
          () => rows(`select * from public.${t}`),
          /permission denied/,
        ),
      );
    }
    await asRole("authenticated", ids.adminB, () =>
      expectDatabaseError(() => call("item_save", itemInput), /ACCESS_DENIED/),
    );
    await asRole("anon", null, () =>
      expectDatabaseError(
        () =>
          call("settings", { version: 0, timezone: "UTC", currency: "USD" }),
        /permission denied/,
      ),
    );
    assert.equal((await getItem(supply)).created_by, ids.memberA);
  });
  test("home: creation retries are exact and stale item/settings edits cannot overwrite a peer", async () =>
    member(async () => {
      const request = randomUUID();
      const first = await call(
        "item_save",
        { ...itemInput, name: "Batteries" },
        request,
      );
      assert.deepEqual(
        await call("item_save", { ...itemInput, name: "Batteries" }, request),
        first,
      );
      await expectDatabaseError(
        () => call("item_save", { ...itemInput, name: "Changed" }, request),
        /REQUEST_REUSED/,
      );
      const i = await getItem(first.id);
      await call("item_save", { ...i, name: "AA batteries" });
      await expectDatabaseError(
        () => call("item_save", { ...i, name: "Stale" }),
        /CONFLICT/,
      );
      await expectDatabaseError(
        () =>
          call("settings", { version: 0, timezone: "UTC", currency: "USD" }),
        /CONFLICT/,
      );
      await expectDatabaseError(
        () =>
          call("settings", {
            version: 1,
            timezone: "Fake/Zone",
            currency: "USD",
          }),
        /timezone/,
      );
    }));
  test("home: plan references and supplied actors cannot bypass household boundaries", async () => {
    let foreign;
    await asRole("authenticated", ids.adminB, async () => {
      await call(
        "settings",
        { version: 0, timezone: "UTC", currency: "USD" },
        randomUUID(),
        fixture.householdB,
      );
      foreign = (
        await call("item_save", itemInput, randomUUID(), fixture.householdB)
      ).id;
    });
    await member(async () => {
      await expectDatabaseError(
        () => call("plan_save", { ...planInput, item_id: foreign }),
        /Invalid linked item/,
      );
      await expectDatabaseError(
        () => call("plan_save", { ...planInput, assignee: ids.adminB }),
        /Invalid assignee/,
      );
      await expectDatabaseError(
        () =>
          call("plan_save", {
            ...planInput,
            supplies: [{ item_id: foreign, quantity: 1 }],
          }),
        /Invalid supply/,
      );
      plan = (
        await call("plan_save", {
          ...planInput,
          item_id: asset,
          assignee: ids.memberA,
          supplies: [{ item_id: supply, quantity: 1 }],
          created_by: ids.adminB,
        })
      ).id;
      assert.equal((await getPlan(plan)).created_by, ids.memberA);
    });
  });
  test("home: completion atomically consumes supplies and creates one successor; replay never consumes twice", async () =>
    member(async () => {
      const p = await getPlan(plan),
        o = await occurrence(plan),
        request = randomUUID();
      const payload = {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        performed_on: "2026-02-02",
        supplies: [{ item_id: supply, quantity: 1 }],
      };
      const result = await call("complete", payload, request);
      assert.equal(result.next_date, "2026-05-02");
      assert.equal(Number((await getItem(supply)).balance), 1);
      assert.deepEqual(await call("complete", payload, request), result);
      await expectDatabaseError(() => call("complete", payload), /CONFLICT/);
      assert.equal(Number((await getItem(supply)).balance), 1);
      assert.equal(
        (await occurrence(plan)).nominal_date.toISOString().slice(0, 10),
        "2026-05-02",
      );
    }));
  test("home: insufficient stock rolls back events and schedule; count conflicts and negative usage reject", async () =>
    member(async () => {
      const p = await getPlan(plan),
        o = await occurrence(plan),
        i = await getItem(supply);
      const count = Number(
        (await one("select count(*) as n from public.home_events")).n,
      );
      await expectDatabaseError(
        () =>
          call("complete", {
            id: o.id,
            version: o.version,
            plan_version: p.version,
            performed_on: "2026-05-02",
            supplies: [{ item_id: supply, quantity: 2 }],
          }),
        /INSUFFICIENT_STOCK/,
      );
      assert.equal(
        Number((await one("select count(*) as n from public.home_events")).n),
        count,
      );
      assert.equal((await occurrence(plan)).id, o.id);
      await call("stock", {
        id: i.id,
        version: i.version,
        reason: "receipt",
        quantity: 2,
      });
      await expectDatabaseError(
        () =>
          call("stock", {
            id: i.id,
            version: i.version,
            reason: "count",
            quantity: 1,
          }),
        /CONFLICT/,
      );
      await expectDatabaseError(
        () =>
          call("complete", {
            id: o.id,
            version: o.version,
            plan_version: p.version,
            supplies: [{ item_id: supply, quantity: -1 }],
          }),
        /Invalid usage/,
      );
      assert.equal(Number((await getItem(supply)).balance), 3);
    }));
  test("home: month-end anchoring, leap dates, fixed late completion, snooze and skip preserve semantics", async () =>
    member(async () => {
      const id = (
        await call("plan_save", {
          ...planInput,
          repeat_every: 1,
          repeat_mode: "fixed",
        })
      ).id;
      let p = await getPlan(id),
        o = await occurrence(id);
      await call("reschedule", {
        id,
        version: p.version,
        occurrence_version: o.version,
        due_date: "2026-02-10",
      });
      o = await occurrence(id);
      let result = await call("complete", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        performed_on: "2026-02-10",
      });
      assert.equal(result.next_date, "2026-02-28");
      o = await occurrence(id);
      result = await call("complete", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        performed_on: "2026-04-15",
      });
      assert.equal(result.next_date, "2026-04-30");
      assert.equal(
        (
          await one("select missed from public.home_events where id=$1", [
            result.id,
          ])
        ).missed,
        1,
      );
      o = await occurrence(id);
      await expectDatabaseError(
        () =>
          call("skip", {
            id: o.id,
            version: o.version,
            plan_version: p.version,
            performed_on: "2026-04-30",
          }),
        /reason/,
      );
      result = await call("skip", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        performed_on: "2026-04-30",
        note: "Not required",
      });
      assert.equal(result.next_date, "2026-05-31");
    }));
  test("home: restocks remain open for partial receipts, deduplicate plans and archive on fulfillment", async () =>
    member(async () => {
      const id = (
        await call("plan_save", {
          ...planInput,
          kind: "restock",
          item_id: supply,
          repeat_unit: "none",
          quantity: 3,
        })
      ).id;
      await expectDatabaseError(
        () =>
          call("plan_save", {
            ...planInput,
            kind: "restock",
            item_id: supply,
            repeat_unit: "none",
            quantity: 2,
          }),
        /home_one_restock/,
      );
      let p = await getPlan(id),
        o = await occurrence(id);
      await call("complete", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        quantity: 1,
      });
      p = await getPlan(id);
      o = await occurrence(id);
      assert.equal(Number(p.quantity), 2);
      await call("complete", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        quantity: 2,
      });
      assert.ok((await getPlan(id)).archived_at);
      assert.equal(
        (
          await rows(
            "select * from public.home_occurrences where plan_id=$1 and status='open'",
            [id],
          )
        ).length,
        0,
      );
    }));
  test("home: stocktakes adjust physical count; corrections preserve history and ledger reconciles", async () =>
    member(async () => {
      const id = (
        await call("plan_save", {
          ...planInput,
          kind: "stocktake",
          item_id: supply,
          repeat_unit: "none",
        })
      ).id;
      const p = await getPlan(id),
        o = await occurrence(id),
        i = await getItem(supply);
      const result = await call("complete", {
        id: o.id,
        version: o.version,
        plan_version: p.version,
        item_version: i.version,
        quantity: 4,
      });
      assert.equal(Number((await getItem(supply)).balance), 4);
      await call("correct", {
        id: result.id,
        note: "Found another filter",
        supplies: [
          {
            item_id: supply,
            version: (await getItem(supply)).version,
            quantity: 1,
          },
        ],
      });
      assert.equal(Number((await getItem(supply)).balance), 5);
      const mismatch = await rows(
        "select i.id from public.home_items i left join public.home_stock_movements m on m.item_id=i.id group by i.id having i.balance<>coalesce(sum(m.quantity),0)",
      );
      assert.deepEqual(mismatch, []);
    }));
  test("home: archive requires pausing dependencies; revoked creator loses replay and records survive", async () => {
    await member(async () => {
      const i = await getItem(supply),
        p = await getPlan(plan);
      await expectDatabaseError(
        () =>
          call("item_archive", {
            id: i.id,
            version: i.version,
            archived: true,
          }),
        /Pause or archive/,
      );
      await call("plan_state", {
        id: p.id,
        version: p.version,
        paused: true,
        archived: false,
      });
      // Completed stocktake plan still refers to item; explicitly pause it too.
      for (const q of await rows(
        "select * from public.home_plans where item_id=$1 and archived_at is null",
        [supply],
      ))
        await call("plan_state", {
          id: q.id,
          version: q.version,
          paused: true,
          archived: false,
        });
      await call("item_archive", {
        id: i.id,
        version: i.version,
        archived: true,
      });
      await expectDatabaseError(
        async () =>
          call("plan_state", {
            id: p.id,
            version: (await getPlan(p.id)).version,
            paused: false,
            archived: false,
          }),
        /Restore linked items/,
      );
      await call("item_archive", {
        id: i.id,
        version: (await getItem(i.id)).version,
        archived: false,
      });
    });
    await db.query(
      "delete from public.household_members where household_id=$1 and user_id=$2",
      [fixture.householdA, ids.memberA],
    );
    await member(async () => {
      assert.deepEqual(
        await rows("select * from public.home_items where id=$1", [supply]),
        [],
      );
      await expectDatabaseError(
        () => call("item_save", itemInput),
        /ACCESS_DENIED/,
      );
    });
    assert.equal((await getItem(supply)).id, supply);
  });
}
