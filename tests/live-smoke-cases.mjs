import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { allowedRequest, api, withQaHousehold } from "../tools/live-smoke.mjs";
import { recoverInterruptedRuns } from "../tools/smoke-cleanup.mjs";

// Exercise the runner's real SQL only against the isolated PGlite harness.
export function registerLiveSmokeTests({ test, db, one, rows, ids }) {
  const createUser = async ({ email, user_metadata, app_metadata }) => {
    const id = randomUUID();
    await rows(
      "insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data) values ($1,$2,$3,$4)",
      [id, email, user_metadata, app_metadata],
    );
    await rows("insert into auth.sessions(user_id) values ($1)", [id]);
    return { id, email };
  };
  const counts = () =>
    one(`select
    (select count(*) from auth.users) as users,
    (select count(*) from auth.sessions) as sessions,
    (select count(*) from public.households) as households,
    (select count(*) from public.household_members) as members,
    (select count(*) from public.recurring_transactions) as schedules`);

  // Age only the isolated Auth fixture. The production cutoff has no override.
  async function interrupted(
    run = randomUUID(),
    role = "Admin",
    overrides = {},
  ) {
    const { id } = await createUser({
      email: `nomarion-smoke-${run}-${role.toLowerCase()}@example.test`,
      user_metadata: { display_name: `Smoke ${role}` },
      app_metadata: { nomarion_smoke_run: run },
      ...overrides,
    });
    await rows(
      "update auth.users set created_at=now()-interval '2 hours',updated_at=now()-interval '2 hours' where id=$1",
      [id],
    );
    await rows(
      "update auth.sessions set created_at=now()-interval '2 hours',updated_at=now()-interval '2 hours' where user_id=$1",
      [id],
    );
    const { household } = await one(
      "select id as household from public.households where created_by=$1",
      [id],
    );
    return { id, household };
  }

  test("scheduled cleanup uses the private operator function and denies application roles", async () => {
    const job = await one(
      "select schedule, command from cron.job where jobname='nomarion-smoke-cleanup'",
    );
    assert.equal(job.schedule, "8,23,38,53 * * * *");
    assert.equal(
      job.command,
      "select * from nomarion_ops.recover_smoke_runs()",
    );
    for (const role of ["anon", "authenticated", "service_role"]) {
      const rights = await one(
        `select has_schema_privilege($1,'nomarion_ops','usage') as access,
        has_function_privilege($1,'nomarion_ops.recover_smoke_runs()','execute') as recover,
        has_function_privilege($1,'nomarion_ops.lock_smoke_run(text)','execute') as lock`,
        [role],
      );
      assert.deepEqual(rights, { access: false, recover: false, lock: false });
    }
    const before = await counts();
    await interrupted();
    assert.deepEqual(await one(job.command), { removed: 1, skipped: 0 });
    assert.deepEqual(await counts(), before);
  });

  test("recovery removes abandoned pairs and partial runs once without changing unrelated memberships", async () => {
    const before = await counts();
    const roster = () =>
      rows(
        "select household_id,user_id,is_admin from public.household_members order by household_id,user_id",
      );
    const original = await roster();
    const run = randomUUID();
    const admin = await interrupted(run);
    const member = await interrupted(run, "Member");
    await rows(
      "insert into public.household_members(household_id,user_id) values ($1,$2)",
      [admin.household, member.id],
    );
    await interrupted();
    assert.deepEqual(await recoverInterruptedRuns(rows), {
      removed: 2,
      skipped: 0,
    });
    assert.deepEqual(await recoverInterruptedRuns(rows), {
      removed: 0,
      skipped: 0,
    });
    assert.deepEqual(await counts(), before);
    assert.deepEqual(await roster(), original);
  });

  test("recent activity protects the entire run, including a login during recovery", async () => {
    await db.exec("begin");
    try {
      const run = randomUUID();
      await interrupted(run);
      const member = await interrupted(run, "Member");
      await rows("update auth.sessions set updated_at=now() where user_id=$1", [
        member.id,
      ]);
      const before = await counts();
      assert.deepEqual(await recoverInterruptedRuns(rows), {
        removed: 0,
        skipped: 0,
      });
      await rows(
        "update auth.sessions set updated_at=created_at where user_id=$1",
        [member.id],
      );
      // Simulate a login between discovery and locking without changing the
      // production function or adding a clock override.
      await db.exec(`alter function nomarion_ops.lock_smoke_run(text) rename to original_lock;
        create function nomarion_ops.lock_smoke_run(run text)
        returns table(actors uuid[],homes uuid[],last_activity timestamptz)
        language plpgsql as $$
        begin
          update auth.users set last_sign_in_at=now() where id='${member.id}';
          return query select * from nomarion_ops.original_lock(run);
        end $$;`);
      assert.deepEqual(await recoverInterruptedRuns(rows), {
        removed: 0,
        skipped: 1,
      });
      assert.deepEqual(await counts(), before);
    } finally {
      await db.exec("rollback");
    }
  });

  test("recovery leaves lookalikes, changed identities, shared households and user data intact", async () => {
    await db.exec("begin");
    try {
      const run = randomUUID();
      await interrupted(run, "Admin", {
        app_metadata: {},
        user_metadata: { display_name: "Smoke Admin", nomarion_smoke_run: run },
      });
      await interrupted("malformed");
      await interrupted(randomUUID(), "Admin", {
        email: "different@example.test",
      });
      const shared = await interrupted();
      await rows(
        "insert into public.household_members(household_id,user_id) values ($1,$2)",
        [shared.household, ids.outsider],
      );
      const kept = await interrupted();
      await rows(
        "insert into public.household_notes(id,household_id,created_by,updated_by) values ($1,$2,$3,$3)",
        [randomUUID(), kept.household, kept.id],
      );
      const before = await counts();
      await interrupted();
      assert.deepEqual(await recoverInterruptedRuns(rows), {
        removed: 1,
        skipped: 3,
      });
      assert.deepEqual(await counts(), before);
      assert.equal(
        (
          await rows(
            "select id from public.household_notes where household_id=$1",
            [kept.household],
          )
        ).length,
        1,
      );
    } finally {
      await db.exec("rollback");
    }
  });

  test("production smoke uses an empty isolated household and removes both identities and sessions", async () => {
    const before = await counts();
    await withQaHousehold(
      { sql: rows, createUser },
      async ({ admin, member, household }) => {
        const roster = await rows(
          "select user_id,is_admin from public.household_members where household_id=$1 order by is_admin desc",
          [household],
        );
        assert.deepEqual(roster, [
          { user_id: admin.id, is_admin: true },
          { user_id: member.id, is_admin: false },
        ]);
        assert(admin.password !== member.password);
        assert.equal((await counts()).schedules, before.schedules);
      },
    );
    assert.deepEqual(await counts(), before);
  });

  test("smoke cleanup covers a lost Auth response, partial setup and failed browser checks", async () => {
    const before = await counts();
    for (const failAt of [1, 2, 3]) {
      let calls = 0;
      const fail = () => {
        if (++calls === failAt) throw Error("simulated failure");
      };
      await assert.rejects(
        withQaHousehold(
          {
            sql: rows,
            createUser: async (input) => {
              const user = await createUser(input);
              fail();
              return user;
            },
          },
          fail,
        ),
        /simulated failure/,
      );
      assert.deepEqual(await counts(), before);
    }
  });

  test("smoke cleanup rechecks deletion after a lost management response", async () => {
    const before = await counts();
    let lost = false;
    const sql = async (query) => {
      const result = await rows(query);
      if (query.includes("delete from auth.users") && !lost) {
        lost = true;
        throw Error("connection closed");
      }
      return result;
    };
    await withQaHousehold({ sql, createUser }, async () => {});
    assert(lost);
    assert.deepEqual(await counts(), before);
  });

  test("smoke cleanup refuses unowned accounts and unrelated household members", async () => {
    for (const changed of ["marker", "membership"]) {
      await db.exec("begin");
      try {
        await assert.rejects(
          withQaHousehold(
            { sql: rows, createUser },
            async ({ admin, household }) => {
              if (changed === "marker")
                await rows(
                  "update auth.users set raw_app_meta_data='{}' where id=$1",
                  [admin.id],
                );
              else
                await rows(
                  "insert into public.household_members(household_id,user_id) values ($1,$2)",
                  [household, ids.outsider],
                );
            },
          ),
          /Could not verify isolated QA cleanup/,
        );
      } finally {
        await db.exec("rollback");
      }
    }
  });

  test("smoke browser permits schedule reads but denies saves, direct writes and other origins", () => {
    const site = "https://nomarion.com";
    const allowed = (path, method = "POST", origin = api) =>
      allowedRequest(
        { url: () => origin + path, method: () => method },
        site,
        "test",
      );
    assert(allowed("/rest/v1/rpc/recurring_finance_snapshot"));
    assert(allowed("/auth/v1/token?grant_type=password"));
    assert(!allowed("/rest/v1/rpc/change_recurring_transaction"));
    assert(!allowed("/rest/v1/rpc/change_recurring_transaction", "GET"));
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      assert(!allowed("/rest/v1/recurring_transactions", method));
      assert(!allowed("/api/ai/actions", method, site));
    }
    assert(!allowed("/auth/v1/admin/users"));
    assert(!allowed("/rest/v1/rpc/load_health"));
    assert(!allowed("/api/unknown", "GET", site));
    assert(
      !allowed(
        "/auth/v1/token?grant_type=password",
        "POST",
        "https://invalid.example",
      ),
    );
  });
}
