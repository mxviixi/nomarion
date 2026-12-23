#!/usr/bin/env node
// Explicit hosted QA. Creates two random Auth users and fictional households,
// verifies account-deletion topology/session behavior, then removes all QA data.
// It never prints identities, credentials, tokens, household IDs, or content.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  printFatal,
  projectRequest,
  readAccessToken,
  readServerEnv,
  readState,
  runSql,
  sqlLiteral,
} from "./infra-common.mjs";

if (process.argv[2] !== "--live")
  throw new Error("Use --live only for an authorized hosted release check.");

const state = readState();
assert.equal(state.project_ref, "ybabqtixlamsmrzrczqw");
const managementToken = readAccessToken();
const server = readServerEnv();
assert.equal(server.SUPABASE_PROJECT_REF, state.project_ref);
assert.equal(server.SUPABASE_URL, `https://${state.project_ref}.supabase.co`);
assert.ok(server.SUPABASE_SERVICE_ROLE_KEY);
const serviceKey = server.SUPABASE_SERVICE_ROLE_KEY;
const api = server.SUPABASE_URL;
const q = (sql) => runSql(managementToken, state.project_ref, sql);

const marker = randomUUID();
const password = `${randomBytes(24).toString("base64url")}aA1!`;
const emails = [
  `account-delete-owner-${marker}@example.test`,
  `account-delete-member-${marker}@example.test`,
];
const users = [];

async function request(path, { method = "GET", token = serviceKey, body } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let value = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = text;
  }
  return { response, value };
}

async function cleanup() {
  if (!users.length) return;
  const ids = users.map((user) => sqlLiteral(user.id)).join(",");
  await q(`begin;
    delete from public.households where id in (
      select household_id from public.household_members where user_id in (${ids})
    );
    delete from auth.users where id in (${ids});
    commit;`);
  const [remaining] = await q(
    `select count(*)::integer count from auth.users where id in (${ids})`,
  );
  assert.equal(Number(remaining.count), 0);
  users.length = 0;
  console.log("Disposable account-deletion QA users and households removed.");
}

try {
  const [functionCheck] = await q(`select
    to_regprocedure('public.delete_account(text)') is not null as present,
    has_function_privilege('authenticated','public.delete_account(text)','execute') as authenticated_execute,
    has_function_privilege('anon','public.delete_account(text)','execute') as anon_execute`);
  assert.equal(functionCheck.present, true);
  assert.equal(functionCheck.authenticated_execute, true);
  assert.equal(functionCheck.anon_execute, false);

  for (const [index, email] of emails.entries()) {
    const created = await projectRequest(
      api,
      serviceKey,
      "POST",
      "/auth/v1/admin/users",
      {
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: `Account deletion QA ${index + 1}` },
      },
    );
    assert.match(created.id, /^[0-9a-f-]{36}$/i);
    users.push({ id: created.id, email });
  }

  const owner = users[0];
  const member = users[1];
  const [ownerHousehold] = await q(
    `select id::text from public.households where created_by=${sqlLiteral(owner.id)}::uuid`,
  );
  const [role] = await q(
    `select id::text from public.household_roles where household_id=${sqlLiteral(ownerHousehold.id)}::uuid and is_default`,
  );
  await q(`begin;
    insert into public.household_members(household_id,user_id,is_admin)
      values(${sqlLiteral(ownerHousehold.id)},${sqlLiteral(member.id)},false);
    insert into public.household_member_roles(household_id,user_id,role_id)
      values(${sqlLiteral(ownerHousehold.id)},${sqlLiteral(member.id)},${sqlLiteral(role.id)});
    commit;`);

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email: owner.email, password },
  });
  assert.equal(signedIn.response.status, 200);
  const accessToken = signedIn.value.access_token;
  assert.ok(accessToken);

  const blocked = await request("/rest/v1/rpc/delete_account", {
    method: "POST",
    token: accessToken,
    body: { p_confirmation: "DELETE MY ACCOUNT" },
  });
  assert.equal(blocked.response.status, 400);
  assert.match(JSON.stringify(blocked.value), /ACCOUNT_TRANSFER_REQUIRED/);

  const [stillPresent] = await q(
    `select exists(select 1 from auth.users where id=${sqlLiteral(owner.id)}::uuid) as present`,
  );
  assert.equal(stillPresent.present, true);

  await q(`begin;
    select set_config('request.jwt.claim.sub',${sqlLiteral(owner.id)},true);
    set local role authenticated;
    select public.set_member_admin(${sqlLiteral(ownerHousehold.id)},${sqlLiteral(member.id)},true);
    commit;`);

  const deleted = await request("/rest/v1/rpc/delete_account", {
    method: "POST",
    token: accessToken,
    body: { p_confirmation: "DELETE MY ACCOUNT" },
  });
  assert.ok(deleted.response.ok, `Deletion returned ${deleted.response.status}`);

  const [result] = await q(`select
    exists(select 1 from auth.users where id=${sqlLiteral(owner.id)}::uuid) as auth_user,
    exists(select 1 from public.profiles where id=${sqlLiteral(owner.id)}::uuid) as profile,
    exists(select 1 from public.households where id=${sqlLiteral(ownerHousehold.id)}::uuid) as household,
    (select created_by=${sqlLiteral(member.id)}::uuid from public.households where id=${sqlLiteral(ownerHousehold.id)}::uuid) as reassigned,
    exists(select 1 from public.household_members where household_id=${sqlLiteral(ownerHousehold.id)}::uuid and user_id=${sqlLiteral(member.id)}::uuid and is_admin) as replacement_admin`);
  assert.equal(result.auth_user, false);
  assert.equal(result.profile, false);
  assert.equal(result.household, true);
  assert.equal(result.reassigned, true);
  assert.equal(result.replacement_admin, true);

  const oldSession = await request("/auth/v1/user", { token: accessToken });
  assert.ok(
    oldSession.response.status === 401 || oldSession.response.status === 403,
    `Deleted session remained usable (${oldSession.response.status})`,
  );

  console.log(
    "Hosted account-deletion verification passed: RPC grants, last-admin block, atomic Auth/profile deletion, household reassignment, and session revocation.",
  );
} catch (error) {
  printFatal(error, [managementToken, serviceKey, password, ...emails]);
} finally {
  try {
    await cleanup();
  } catch (error) {
    printFatal(error, [managementToken, serviceKey, password, ...emails]);
    console.error("Account-deletion QA cleanup needs operator attention.");
  }
}
