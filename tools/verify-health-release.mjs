#!/usr/bin/env node
// Explicit live QA: creates a synthetic profile under an existing testable
// household member, verifies authorization, then permanently removes it.
// It does not print account identities, tokens, household IDs, or health data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  printFatal,
  readAccessToken,
  readState,
  runSql,
  sqlLiteral,
} from "./infra-common.mjs";

if (process.argv[2] !== "--live")
  throw new Error("Use --live only for an authorized production release.");

const state = readState();
assert.equal(state.project_ref, "ybabqtixlamsmrzrczqw");
const token = readAccessToken();
const q = (sql) => runSql(token, state.project_ref, sql);
const request = () => sqlLiteral(randomUUID());
const claims = (actor) =>
  `select set_config('request.jwt.claim.sub',${sqlLiteral(actor)},true); set local role authenticated;`;
const mutate = (household, profile, operation, data) =>
  `public.mutate_health(${sqlLiteral(household)},${profile ? sqlLiteral(profile) : "null::uuid"},${request()},${sqlLiteral(operation)},${sqlLiteral(JSON.stringify(data))}::jsonb)`;

let profile = null;
let owner = null;
async function cleanup() {
  if (!profile || !owner) return;
  await q(`begin;
    do $$ begin
      if not exists(select 1 from public.health_profiles where id=${sqlLiteral(profile)} and owner_id=${sqlLiteral(owner)} and display_name='Health release verification') then
        raise exception 'Health QA profile identity mismatch';
      end if;
    end $$;
    delete from public.health_profiles where id=${sqlLiteral(profile)} and owner_id=${sqlLiteral(owner)} and display_name='Health release verification';
    commit;`);
  const [remaining] = await q(
    `select count(*)::integer remaining from public.health_profiles where id=${sqlLiteral(profile)}`,
  );
  assert.equal(Number(remaining.remaining), 0);
  profile = null;
  console.log(
    "Disposable Health QA profile and all associated records removed.",
  );
}

try {
  const [checks] = await q(`select
    (select count(*) from pg_class where relnamespace='public'::regnamespace and relname in ('health_profiles','health_access_grants','health_observations','health_records','health_appointments','health_access_audit','health_mutation_receipts') and relrowsecurity) as rls,
    has_function_privilege('authenticated','public.load_health(uuid,uuid)','execute') as load_rpc,
    has_function_privilege('anon','public.load_health(uuid,uuid)','execute') as anon_load,
    has_function_privilege('authenticated','public.mutate_health(uuid,uuid,uuid,text,jsonb)','execute') as mutate_rpc,
    has_function_privilege('anon','public.mutate_health(uuid,uuid,uuid,text,jsonb)','execute') as anon_mutate`);
  assert.equal(Number(checks.rls), 7);
  assert.equal(checks.load_rpc, true);
  assert.equal(checks.anon_load, false);
  assert.equal(checks.mutate_rpc, true);
  assert.equal(checks.anon_mutate, false);

  const [fixture] = await q(`select hm.household_id,
      min(hm.user_id::text) filter(where hp.id is null) as owner,
      max(hm.user_id::text) as grantee
    from public.household_members hm
    left join public.health_profiles hp on hp.owner_id=hm.user_id
    group by hm.household_id
    having count(*)>=2 and count(*) filter(where hp.id is null)>=1
    order by hm.household_id limit 1`);
  assert.ok(
    fixture,
    "A two-adult household with an unused Health profile is required for live QA",
  );
  owner = fixture.owner;
  let grantee = fixture.grantee;
  if (grantee === owner) {
    const [peer] = await q(
      `select user_id::text grantee from public.household_members where household_id=${sqlLiteral(fixture.household_id)} and user_id<>${sqlLiteral(owner)} order by user_id limit 1`,
    );
    grantee = peer.grantee;
  }

  await q(`begin;${claims(owner)}
    select ${mutate(fixture.household_id, null, "profile_create", {
      display_name: "Health release verification",
      timezone: "UTC",
      consent_version: "health-v1",
      adult_confirmed: true,
    })};commit;`);
  const [created] = await q(
    `select id::text from public.health_profiles where owner_id=${sqlLiteral(owner)} and display_name='Health release verification'`,
  );
  profile = created.id;

  await q(`begin;${claims(owner)}
    select ${mutate(fixture.household_id, profile, "grant_set", {
      grantee_id: grantee,
      permission: "view",
    })};
    select ${mutate(fixture.household_id, profile, "observation_save", {
      kind: "weight",
      value_primary: 1,
      unit: "kg",
      source: "synthetic release check",
      observed_at: new Date().toISOString(),
    })};commit;`);

  const [shared] = await q(`begin;${claims(grantee)}
    select public.load_health(${sqlLiteral(fixture.household_id)},${sqlLiteral(profile)}) as data;commit;`);
  assert.equal(shared.data.observations.length, 1);
  const deniedWrite = await Promise.allSettled([
    q(
      `begin;${claims(grantee)}select ${mutate(
        fixture.household_id,
        profile,
        "record_save",
        {
          kind: "condition",
          title: "synthetic",
          status: "active",
        },
      )};rollback;`,
    ),
  ]);
  assert.equal(deniedWrite[0].status, "rejected");
  assert.match(String(deniedWrite[0].reason), /ACCESS_DENIED/);

  await q(
    `begin;${claims(owner)}select ${mutate(
      fixture.household_id,
      profile,
      "grant_set",
      {
        grantee_id: grantee,
        permission: "manage",
      },
    )};commit;`,
  );
  await q(
    `begin;${claims(grantee)}select ${mutate(
      fixture.household_id,
      profile,
      "appointment_save",
      {
        title: "Synthetic release check",
        starts_at: "2027-01-01T12:00:00Z",
        timezone: "UTC",
        status: "upcoming",
      },
    )};commit;`,
  );
  await q(
    `begin;${claims(owner)}select ${mutate(
      fixture.household_id,
      profile,
      "grant_revoke",
      {
        grantee_id: grantee,
      },
    )};commit;`,
  );
  const deniedRead = await Promise.allSettled([
    q(
      `begin;${claims(grantee)}select public.load_health(${sqlLiteral(fixture.household_id)},${sqlLiteral(profile)});rollback;`,
    ),
  ]);
  assert.equal(deniedRead[0].status, "rejected");
  assert.match(String(deniedRead[0].reason), /ACCESS_DENIED/);

  const [exported] = await q(`begin;${claims(owner)}
    select public.export_health(${sqlLiteral(fixture.household_id)},${sqlLiteral(profile)}) as data;commit;`);
  assert.equal(exported.data.observations.length, 1);
  assert.equal(exported.data.appointments.length, 1);
  await q(`begin;${claims(owner)}
    select public.delete_health_profile(${sqlLiteral(fixture.household_id)},${sqlLiteral(profile)},'DELETE MY HEALTH PROFILE');commit;`);
  const [remaining] = await q(
    `select count(*)::integer remaining from public.health_profiles where id=${sqlLiteral(profile)}`,
  );
  assert.equal(Number(remaining.remaining), 0);
  profile = null;
  console.log(
    "Hosted Health verification passed: RLS/RPC grants, owner-only default, exact view/manage access, revocation, export, and deletion.",
  );
} catch (error) {
  printFatal(error, [token]);
} finally {
  if (profile) {
    try {
      await cleanup();
    } catch (error) {
      printFatal(error, [token]);
      console.error("Health QA cleanup needs operator attention.");
    }
  }
}
