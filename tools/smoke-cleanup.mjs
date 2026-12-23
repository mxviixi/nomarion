import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { sqlLiteral } from "./infra-common.mjs";

const literals = (values) => values.map(sqlLiteral).join(",");

// The hosted timer and smoke startup run the same guarded operation.
export async function recoverInterruptedRuns(sql) {
  const [result] = await sql("select * from nomarion_ops.recover_smoke_runs()");
  assert(
    Number.isInteger(result?.removed) && Number.isInteger(result?.skipped),
  );
  return result;
}

export function newSmokeRun(sql) {
  const run = randomUUID();
  const users = ["Admin", "Member"].map((role) => ({
    name: `Smoke ${role}`,
    email: `nomarion-smoke-${run}-${role.toLowerCase()}@example.test`,
  }));
  const emails = literals(users.map((u) => u.email));
  const marked = `u.raw_app_meta_data->>'nomarion_smoke_run' = ${sqlLiteral(run)}`;
  // Match both directions. A missing marker on an expected address or an
  // unexpected address with this marker must disqualify the whole run.
  const scope = `(u.email in (${emails}) or ${marked})`;
  const lookup = () =>
    sql(`
    select u.id, u.email, h.id as household,
      (${marked} and u.email in (${emails})) as owned
    from auth.users u left join public.households h on h.created_by=u.id
    where ${scope}`);

  // Retain the same IDs if the delete committed but the connection dropped.
  let targets;
  async function remove() {
    const rows = await lookup();
    if (!rows.length && targets) return verifyRemoved(targets);
    const owned =
      rows.length <= 2 &&
      rows.every((r) => r.owned && r.household) &&
      new Set(rows.map((r) => r.id)).size === rows.length &&
      users.every(
        (user) =>
          !user.id ||
          rows.some((r) => r.id === user.id && r.email === user.email),
      );
    assert(owned);
    if (!rows.length) return true;
    const ids = literals(rows.map((r) => r.id));
    const homes = literals(rows.map((r) => r.household));
    targets = { ids, homes };

    // Only immediate teardown may remove a fresh run. Require the exact
    // accounts and households we saw, plus all the shared database guards.
    await sql(`do $cleanup$
      declare target record;
      begin
        select * into target from nomarion_ops.lock_smoke_run(${sqlLiteral(run)});
        if not found or not (target.actors @> array[${ids}]::uuid[]
          and target.actors <@ array[${ids}]::uuid[]
          and target.homes @> array[${homes}]::uuid[]
          and target.homes <@ array[${homes}]::uuid[])
        then return; end if;
        delete from public.households where id=any(target.homes);
        delete from auth.users where id=any(target.actors);
      end $cleanup$`);
    return verifyRemoved(targets);
  }

  async function verifyRemoved({ ids, homes }) {
    const [check] = await sql(`select
      not exists(select 1 from auth.users u where u.id in (${ids}) or ${scope})
      and not exists(select 1 from auth.sessions where user_id in (${ids}))
      and not exists(select 1 from public.profiles where id in (${ids}))
      and not exists(select 1 from public.households where id in (${homes}))
      and not exists(select 1 from public.household_members where user_id in (${ids}) or household_id in (${homes}))
      as removed`);
    assert(check.removed);
  }

  async function cleanup() {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await remove();
        return;
      } catch (error) {
        if (attempt || error.code === "ERR_ASSERTION")
          throw new Error(
            "Could not verify isolated QA cleanup. Review the smoke run before retrying.",
          );
        await delay(500);
      }
    }
  }
  return { run, users, lookup, cleanup };
}
