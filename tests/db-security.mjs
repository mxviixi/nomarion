import { bootstrapPglite } from "./bootstrap-pglite.mjs";
import assert from "node:assert/strict";
import { registerRecurringFinanceTests } from "./recurring-finance-db-cases.mjs";
import { registerLiveSmokeTests } from "./live-smoke-cases.mjs";
import { registerFitnessTests } from "./fitness-db-cases.mjs";
import { registerTravelTests } from "./travel-db-cases.mjs";
import { registerLifeTests } from "./life-db-cases.mjs";
import { registerHouseholdBootstrapTests } from "./household-bootstrap-db-cases.mjs";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { registerHomeTests } from "./home-db-cases.mjs";
import { registerHealthTests } from "./health-db-cases.mjs";
import { registerNotesTests } from "./notes-db-cases.mjs";
import { registerAiTests } from "./ai-db-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const migrationDirectory = join(here, "..", "supabase", "migrations");
const migrationFiles = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith(".sql"))
  .map((name) => ({ name, path: join(migrationDirectory, name) }));
const extraMigrationPath = process.env.NOMARION_EXTRA_MIGRATION_DIR;
if (extraMigrationPath) {
  const info = await stat(extraMigrationPath);
  const names = info.isDirectory()
    ? (await readdir(extraMigrationPath)).filter((name) =>
        name.endsWith(".sql"),
      )
    : [extraMigrationPath.split("/").at(-1)];
  for (const name of names) {
    if (!name) continue;
    migrationFiles.push({
      name,
      path: info.isDirectory()
        ? join(extraMigrationPath, name)
        : extraMigrationPath,
    });
  }
}
const migrations = await Promise.all(
  migrationFiles
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => readFile(entry.path, "utf8")),
);
const db = new PGlite({ extensions: { pgcrypto } });

const ids = {
  adminA: "11111111-1111-4111-8111-111111111111",
  memberA: "22222222-2222-4222-8222-222222222222",
  adminB: "33333333-3333-4333-8333-333333333333",
  outsider: "44444444-4444-4444-8444-444444444444",
  lastOnly: "55555555-5555-4555-8555-555555555555",
  lastHelper: "66666666-6666-4666-8666-666666666666",
  acceptorOne: "77777777-7777-4777-8777-777777777777",
  acceptorTwo: "88888888-8888-4888-8888-888888888888",
  invitedOne: "99999999-9999-4999-8999-999999999999",
  invitedTwo: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  deleteOwner: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  deleteMember: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  deleteSolo: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

const emails = Object.fromEntries(
  Object.keys(ids).map((key) => [key, `${key.toLowerCase()}@example.test`]),
);
const tableNames = [
  "profiles",
  "households",
  "household_members",
  "household_roles",
  "household_role_apps",
  "household_member_roles",
  "household_invites",
  "financial_profiles",
  "recurring_transactions",
  "health_profiles",
  "health_access_grants",
  "health_observations",
  "health_records",
  "health_appointments",
  "health_access_audit",
  "health_mutation_receipts",
  "life_inbox_items",
  "life_item_preferences",
  "life_daily_capacity",
  "life_reminders",
  "life_routines",
  "life_routine_runs",
  "life_request_receipts",
];

const tests = [];
function test(name, run) {
  tests.push({ name, run });
}

function quote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}

async function one(sql, params = []) {
  const result = await rows(sql, params);
  assert.equal(result.length, 1, `Expected one row from: ${sql}`);
  return result[0];
}

async function asRole(role, userId, operation) {
  assert.match(role, /^(anon|authenticated|supabase_auth_admin|service_role)$/);
  await db.exec(
    `reset role; select set_config('request.jwt.claim.sub', ${quote(userId ?? "")}, false); set role ${role}`,
  );
  try {
    return await operation();
  } finally {
    await db.exec(
      "reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claim.iat', '', false)",
    );
  }
}

async function expectDatabaseError(operation, messagePattern) {
  let caught;
  try {
    await operation();
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, "Expected the database operation to fail");
  assert.match(String(caught.message), messagePattern);
}

async function personalHousehold(userId) {
  return (
    await one("select id from public.households where created_by = $1", [
      userId,
    ])
  ).id;
}

async function defaultRole(householdId) {
  return (
    await one(
      "select id from public.household_roles where household_id = $1 and is_default",
      [householdId],
    )
  ).id;
}

async function createInvite(
  actorId,
  householdId,
  token,
  intendedEmail = null,
  maxUses = 1,
) {
  return asRole("authenticated", actorId, async () => {
    const result = await one(
      `select public.create_household_invite(
        $1::uuid, $2::text, now() + interval '1 day', $3::integer, $4::text
      ) as id`,
      [householdId, intendedEmail, maxUses, token],
    );
    return result.id;
  });
}

async function insertInviteDirect({
  householdId,
  token,
  intendedEmail = null,
  expires = "1 day",
  revoked = false,
}) {
  await db.query(
    `insert into public.household_invites(
      household_id, token_hash, intended_email, expires_at, max_uses, created_by, revoked_at
    ) values (
      $1, encode(extensions.digest($2, 'sha256'), 'hex'), $3,
      now() + $4::interval, 1, $5, case when $6 then now() else null end
    )`,
    [householdId, token, intendedEmail, expires, ids.adminA, revoked],
  );
}

function hookEvent(email, token) {
  return {
    metadata: { name: "before-user-created" },
    user: {
      email,
      user_metadata:
        token === undefined ? {} : { nomarion_invite_token: token },
    },
  };
}

async function callHook(email, token) {
  return asRole("supabase_auth_admin", null, async () => {
    const result = await one(
      "select public.hook_validate_invited_signup($1::jsonb) as result",
      [JSON.stringify(hookEvent(email, token))],
    );
    return result.result;
  });
}

async function bootstrap() {
  await bootstrapPglite(db, migrations);

  const initialUsers = [
    ["adminA", "Admin A"],
    ["memberA", "Member A"],
    ["adminB", "Admin B"],
    ["outsider", "Outsider"],
    ["lastOnly", "Last Only"],
    ["lastHelper", "Last Helper"],
    ["acceptorOne", "Acceptor One"],
    ["acceptorTwo", "Acceptor Two"],
    ["deleteOwner", "Delete Owner"],
    ["deleteMember", "Delete Member"],
    ["deleteSolo", "Delete Solo"],
  ];
  for (const [key, displayName] of initialUsers) {
    await db.query(
      "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)",
      [ids[key], emails[key], JSON.stringify({ display_name: displayName })],
    );
  }

  const householdA = await personalHousehold(ids.adminA);
  const householdB = await personalHousehold(ids.adminB);
  const lastHousehold = await personalHousehold(ids.lastOnly);
  const roleA = await defaultRole(householdA);
  const roleB = await defaultRole(householdB);
  await db.query(
    `insert into public.household_members(household_id, user_id, is_admin)
     values ($1, $2, false), ($3, $4, true)`,
    [householdA, ids.memberA, lastHousehold, ids.lastHelper],
  );
  await db.query(
    "insert into public.household_member_roles(household_id, user_id, role_id) values ($1, $2, $3)",
    [householdA, ids.memberA, roleA],
  );
  return { householdA, householdB, lastHousehold, roleA, roleB };
}

const fixture = await bootstrap();

test("anonymous callers cannot read private tables or call household RPCs", async () => {
  for (const table of tableNames) {
    await expectDatabaseError(
      () => asRole("anon", null, () => rows(`select * from public.${table}`)),
      /permission denied/i,
    );
  }
  await expectDatabaseError(
    () =>
      asRole("anon", null, () =>
        rows("select public.create_household('Anonymous')"),
      ),
    /permission denied/i,
  );
});

test("RLS hides every cross-household relation and profile", async () => {
  await asRole("authenticated", ids.memberA, async () => {
    assert.deepEqual(
      await rows("select id from public.households where id = $1", [
        fixture.householdB,
      ]),
      [],
    );
    assert.deepEqual(
      await rows(
        "select household_id from public.household_members where household_id = $1",
        [fixture.householdB],
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        "select household_id from public.household_roles where household_id = $1",
        [fixture.householdB],
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        `select a.role_id from public.household_role_apps a
         join public.household_roles r on r.id = a.role_id where r.household_id = $1`,
        [fixture.householdB],
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        "select household_id from public.household_member_roles where household_id = $1",
        [fixture.householdB],
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        "select household_id from public.household_invites where household_id = $1",
        [fixture.householdB],
      ),
      [],
    );
    assert.deepEqual(
      await rows("select id from public.profiles where id = $1", [ids.adminB]),
      [],
    );
  });
});

test("an administrator cannot use RPCs against another household", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows("select public.update_household_name($1, 'Taken over')", [
          fixture.householdB,
        ]),
      ),
    /household admin required/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows(
          "select public.update_household_role($1, 'Taken over', array['finance']::text[])",
          [fixture.roleB],
        ),
      ),
    /household admin required/i,
  );
});

test("authenticated users cannot directly escalate membership, roles, profiles, or truncate data", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows(
          "insert into public.household_members(household_id, user_id, is_admin) values ($1, $2, true)",
          [fixture.householdA, ids.outsider],
        ),
      ),
    /permission denied/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows(
          "update public.household_members set is_admin = true where household_id = $1 and user_id = $2",
          [fixture.householdA, ids.memberA],
        ),
      ),
    /permission denied/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows(
          "insert into public.household_roles(household_id, name) values ($1, 'Escalated')",
          [fixture.householdA],
        ),
      ),
    /permission denied/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows(
          "insert into public.household_role_apps(role_id, app_id) values ($1, 'finance')",
          [fixture.roleA],
        ),
      ),
    /permission denied/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows("insert into public.household_member_roles values ($1, $2, $3)", [
          fixture.householdA,
          ids.memberA,
          fixture.roleB,
        ]),
      ),
    /permission denied/i,
  );
  await asRole("authenticated", ids.memberA, async () => {
    assert.deepEqual(
      await rows(
        "update public.profiles set display_name = 'Changed' where id = $1 returning id",
        [ids.adminA],
      ),
      [],
    );
    assert.equal(
      (
        await rows(
          "update public.profiles set display_name = 'Member A Updated' where id = $1 returning id",
          [ids.memberA],
        )
      ).length,
      1,
    );
  });
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.memberA, () =>
        rows("update public.profiles set id = $1 where id = $2", [
          ids.outsider,
          ids.memberA,
        ]),
      ),
    /permission denied/i,
  );
  for (const table of tableNames) {
    await expectDatabaseError(
      () =>
        asRole("authenticated", ids.memberA, () =>
          rows(`truncate table public.${table}`),
        ),
      /permission denied/i,
    );
  }
});

test("the final administrator cannot be demoted or removed", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows("select public.set_member_admin($1, $2, false)", [
          fixture.householdA,
          ids.adminA,
        ]),
      ),
    /must retain an administrator/i,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows("select public.remove_household_member($1, $2)", [
          fixture.householdA,
          ids.adminA,
        ]),
      ),
    /must retain an administrator/i,
  );
});

test("a user cannot be removed from their final household", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.lastOnly, () =>
        rows("select public.remove_household_member($1, $2)", [
          fixture.lastHousehold,
          ids.lastOnly,
        ]),
      ),
    /must retain a household/i,
  );
});

test("role assignment rejects a role from another household", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows("select public.set_member_roles($1, $2, array[$3]::uuid[])", [
          fixture.householdA,
          ids.memberA,
          fixture.roleB,
        ]),
      ),
    /role belongs to another household/i,
  );
  await expectDatabaseError(
    () =>
      rows("insert into public.household_member_roles values ($1, $2, $3)", [
        fixture.householdA,
        ids.memberA,
        fixture.roleB,
      ]),
    /foreign key constraint/i,
  );
});

test("the Before User Created hook returns exactly {} for valid invites and structured rejection otherwise", async () => {
  const validToken = `valid-hook-${"v".repeat(48)}`;
  const wrongEmailToken = `wrong-email-${"e".repeat(48)}`;
  const expiredToken = `expired-hook-${"x".repeat(48)}`;
  const revokedToken = `revoked-hook-${"r".repeat(48)}`;
  await createInvite(
    ids.adminA,
    fixture.householdA,
    validToken,
    emails.invitedOne,
  );
  await createInvite(
    ids.adminA,
    fixture.householdA,
    wrongEmailToken,
    emails.invitedOne,
  );
  await insertInviteDirect({
    householdId: fixture.householdA,
    token: expiredToken,
    expires: "-1 hour",
  });
  await insertInviteDirect({
    householdId: fixture.householdA,
    token: revokedToken,
    revoked: true,
  });

  assert.deepEqual(await callHook(emails.invitedOne, validToken), {});
  for (const [email, token] of [
    [emails.invitedOne, undefined],
    [emails.invitedOne, `missing-${"m".repeat(48)}`],
    [emails.invitedTwo, wrongEmailToken],
    [emails.invitedOne, expiredToken],
    [emails.invitedOne, revokedToken],
  ]) {
    const result = await callHook(email, token);
    assert.equal(result.error.http_code, 403);
    assert.equal(typeof result.error.message, "string");
  }
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.adminA, () =>
        rows("select public.hook_validate_invited_signup($1::jsonb)", [
          JSON.stringify(hookEvent(emails.invitedOne, validToken)),
        ]),
      ),
    /permission denied/i,
  );
});

test("accepting an invite is single-use and idempotent only for the joined member", async () => {
  const token = `single-use-${"s".repeat(48)}`;
  await createInvite(ids.adminA, fixture.householdA, token, emails.acceptorOne);
  await asRole("authenticated", ids.acceptorOne, async () => {
    assert.equal(
      (await one("select public.accept_household_invite($1) as id", [token]))
        .id,
      fixture.householdA,
    );
    assert.equal(
      (await one("select public.accept_household_invite($1) as id", [token]))
        .id,
      fixture.householdA,
    );
  });
  assert.equal(
    (
      await one(
        `select use_count from public.household_invites
       where token_hash = encode(extensions.digest($1, 'sha256'), 'hex')`,
        [token],
      )
    ).use_count,
    1,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.acceptorTwo, () =>
        rows("select public.accept_household_invite($1)", [token]),
      ),
    /invalid or expired|another email/i,
  );
});

test("expired, revoked, and wrong-email invitations cannot be accepted", async () => {
  const expired = `accept-expired-${"x".repeat(48)}`;
  const revoked = `accept-revoked-${"r".repeat(48)}`;
  const mismatch = `accept-mismatch-${"e".repeat(48)}`;
  await insertInviteDirect({
    householdId: fixture.householdA,
    token: expired,
    expires: "-1 hour",
  });
  const revokedId = await createInvite(ids.adminA, fixture.householdA, revoked);
  await asRole("authenticated", ids.adminA, () =>
    rows("select public.revoke_household_invite($1)", [revokedId]),
  );
  await createInvite(
    ids.adminA,
    fixture.householdA,
    mismatch,
    emails.acceptorOne,
  );

  for (const token of [expired, revoked]) {
    await expectDatabaseError(
      () =>
        asRole("authenticated", ids.acceptorTwo, () =>
          rows("select public.accept_household_invite($1)", [token]),
        ),
      /invalid or expired/i,
    );
  }
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.acceptorTwo, () =>
        rows("select public.accept_household_invite($1)", [mismatch]),
      ),
    /another email/i,
  );
});

test("signup consumes one invite and an exhausted token fails without creating a fallback household", async () => {
  const token = `signup-once-${"o".repeat(48)}`;
  await createInvite(ids.adminA, fixture.householdA, token, null, 1);
  assert.deepEqual(await callHook(emails.invitedOne, token), {});

  await db.query(
    "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)",
    [
      ids.invitedOne,
      emails.invitedOne,
      JSON.stringify({
        display_name: "Invited One",
        nomarion_invite_token: token,
      }),
    ],
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer as count from public.household_members where user_id = $1",
        [ids.invitedOne],
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await one(
        "select household_id from public.household_members where user_id = $1",
        [ids.invitedOne],
      )
    ).household_id,
    fixture.householdA,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer as count from public.households where created_by = $1",
        [ids.invitedOne],
      )
    ).count,
    0,
  );

  const exhaustedHook = await callHook(emails.invitedTwo, token);
  assert.equal(exhaustedHook.error.http_code, 403);
  await expectDatabaseError(
    () =>
      db.query(
        "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)",
        [
          ids.invitedTwo,
          emails.invitedTwo,
          JSON.stringify({
            display_name: "Invited Two",
            nomarion_invite_token: token,
          }),
        ],
      ),
    /became invalid before account creation/i,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer as count from auth.users where id = $1",
        [ids.invitedTwo],
      )
    ).count,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer as count from public.profiles where id = $1",
        [ids.invitedTwo],
      )
    ).count,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer as count from public.households where created_by = $1",
        [ids.invitedTwo],
      )
    ).count,
    0,
  );
});

registerLiveSmokeTests({ test, db, one, rows, ids });

registerRecurringFinanceTests({
  test,
  db,
  one,
  rows,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});

test("financial profiles enforce ownership, household isolation, and plan validation", async () => {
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
  const save = (household, value) =>
    rows("select * from public.save_financial_profile($1, $2::jsonb)", [
      household,
      JSON.stringify(value),
    ]);
  await asRole("authenticated", ids.memberA, async () => {
    const saved = await save(fixture.householdA, plan);
    assert.equal(saved[0].user_id, ids.memberA);
    await save(fixture.householdA, { ...plan, income: 6000 });
    assert.equal(
      (
        await one(
          "select plan from public.financial_profiles where household_id = $1",
          [fixture.householdA],
        )
      ).plan.income,
      6000,
    );
    for (const invalid of [
      {},
      { ...plan, income: -1 },
      { ...plan, income: null },
      { ...plan, income: "5000" },
      { ...plan, age: 35.5 },
      { ...plan, retirementAge: 30 },
      { ...plan, leanSpending: 25000 },
      { ...plan, fatSpending: 20000 },
      { ...plan, extra: 1 },
    ]) {
      await expectDatabaseError(
        () => save(fixture.householdA, invalid),
        /Invalid financial plan/i,
      );
    }
    await expectDatabaseError(
      () => save(fixture.householdB, plan),
      /membership required/i,
    );
    await expectDatabaseError(
      () => rows("update public.financial_profiles set plan = $1", [plan]),
      /permission denied/i,
    );
  });
  await asRole("authenticated", ids.adminA, async () => {
    assert.equal(
      (
        await rows(
          "select * from public.financial_profiles where household_id = $1",
          [fixture.householdA],
        )
      ).length,
      1,
    );
    await expectDatabaseError(
      () => rows("delete from public.financial_profiles"),
      /permission denied/i,
    );
    await expectDatabaseError(
      () =>
        rows("update public.financial_profiles set user_id = $1", [ids.adminA]),
      /permission denied/i,
    );
    await save(fixture.householdA, plan);
    assert.equal(
      (
        await rows(
          "select * from public.financial_profiles where household_id = $1",
          [fixture.householdA],
        )
      ).length,
      2,
    );
  });
  await asRole("authenticated", ids.adminB, async () => {
    assert.deepEqual(
      await rows(
        "select * from public.financial_profiles where household_id = $1",
        [fixture.householdA],
      ),
      [],
    );
  });
  await expectDatabaseError(
    () => asRole("anon", null, () => save(fixture.householdA, plan)),
    /permission denied/i,
  );
  // Membership deletion removes the corresponding plan and future access.
  await db.query(
    "delete from public.household_members where household_id = $1 and user_id = $2",
    [fixture.householdA, ids.memberA],
  );
  assert.equal(
    (
      await rows("select * from public.financial_profiles where user_id = $1", [
        ids.memberA,
      ])
    ).length,
    0,
  );
  await asRole("authenticated", ids.memberA, async () => {
    assert.deepEqual(
      await rows(
        "select * from public.financial_profiles where household_id = $1",
        [fixture.householdA],
      ),
      [],
    );
    await expectDatabaseError(
      () => save(fixture.householdA, plan),
      /membership required/i,
    );
  });
});

test("account deletion preserves shared households and the last-administrator invariant", async () => {
  const sharedHousehold = await personalHousehold(ids.deleteOwner);
  const sharedRole = await defaultRole(sharedHousehold);
  await db.query(
    "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false)",
    [sharedHousehold, ids.deleteMember],
  );
  await db.query(
    "insert into public.household_member_roles(household_id,user_id,role_id) values($1,$2,$3)",
    [sharedHousehold, ids.deleteMember, sharedRole],
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.deleteOwner, () =>
        rows("select public.delete_account('DELETE MY ACCOUNT')"),
      ),
    /ACCOUNT_TRANSFER_REQUIRED/,
  );
  assert.equal(
    (
      await one("select count(*)::integer count from auth.users where id=$1", [
        ids.deleteOwner,
      ])
    ).count,
    1,
  );

  await asRole("authenticated", ids.deleteOwner, () =>
    rows("select public.set_member_admin($1,$2,true)", [
      sharedHousehold,
      ids.deleteMember,
    ]),
  );
  await asRole("authenticated", ids.deleteOwner, () =>
    rows("select public.delete_account('DELETE MY ACCOUNT')"),
  );
  assert.equal(
    (
      await one("select count(*)::integer count from auth.users where id=$1", [
        ids.deleteOwner,
      ])
    ).count,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer count from public.profiles where id=$1",
        [ids.deleteOwner],
      )
    ).count,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer count from public.households where id=$1",
        [sharedHousehold],
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await one("select created_by from public.households where id=$1", [
        sharedHousehold,
      ])
    ).created_by,
    ids.deleteMember,
  );
});

test("account deletion removes a sole member household and rejects weak confirmation", async () => {
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.deleteSolo, () =>
        rows("select public.delete_account('delete')"),
      ),
    /CONFIRMATION_REQUIRED/,
  );
  await expectDatabaseError(
    () =>
      asRole("authenticated", ids.deleteSolo, async () => {
        await db.exec("select set_config('request.jwt.claim.iat', '1', false)");
        return rows("select public.delete_account('DELETE MY ACCOUNT')");
      }),
    /RECENT_AUTHENTICATION_REQUIRED/,
  );
  const household = await personalHousehold(ids.deleteSolo);
  await asRole("authenticated", ids.deleteSolo, () =>
    rows("select public.delete_account('DELETE MY ACCOUNT')"),
  );
  assert.equal(
    (
      await one("select count(*)::integer count from auth.users where id=$1", [
        ids.deleteSolo,
      ])
    ).count,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::integer count from public.households where id=$1",
        [household],
      )
    ).count,
    0,
  );
});

registerAiTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerNotesTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerHomeTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerHealthTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerFitnessTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerTravelTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerLifeTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
registerHouseholdBootstrapTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
});
let failed = 0;
try {
  for (const current of tests) {
    try {
      await current.run();
      console.log(`✓ ${current.name}`);
    } catch (error) {
      failed += 1;
      console.error(`✗ ${current.name}`);
      console.error(
        `  ${String(error?.message ?? error).replaceAll("\n", "\n  ")}`,
      );
    }
  }
} finally {
  await db.close();
}

if (failed) {
  console.error(
    `Database security suite failed: ${failed}/${tests.length} test(s).`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `Database security suite passed: ${tests.length}/${tests.length} tests.`,
  );
}
