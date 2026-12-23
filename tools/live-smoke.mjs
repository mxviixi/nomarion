import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { newSmokeRun } from "./smoke-cleanup.mjs";
import { sqlLiteral } from "./infra-common.mjs";

export const projectRef = "ybabqtixlamsmrzrczqw";
export const api = `https://${projectRef}.supabase.co`;

// Only the Node runner can manage identities. The browser gets an ordinary
// password and may authenticate, read the app, and sign out. No save RPCs.
export function allowedRequest(request, origin, household) {
  const { origin: host, pathname: path, searchParams } = new URL(request.url());
  const method = request.method();
  if (host === origin)
    return (
      method === "GET" &&
      (!path.startsWith("/api/") ||
        path === "/api/ai/entitlements" ||
        path === "/api/ai/action-preference")
    );
  if (host !== api) return false;
  if (method === "OPTIONS") return true;
  if (method === "GET")
    return path === "/auth/v1/user" || /^\/rest\/v1\/[a-z_]+$/.test(path);
  if (method !== "POST") return false;
  switch (path) {
    case "/auth/v1/token":
      return searchParams.get("grant_type") === "password";
    case "/auth/v1/logout":
    case "/rest/v1/rpc/get_household_bootstrap":
    case "/rest/v1/rpc/is_household_member":
    case "/rest/v1/rpc/recurring_finance_snapshot":
      return true;
    case "/rest/v1/rpc/load_health": {
      try {
        const body = request.postDataJSON();
        return body.p_household === household && body.p_profile === null;
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

export async function withQaHousehold({ createUser, sql }, verify) {
  const { run, users, lookup, cleanup } = newSmokeRun(sql);
  assert.equal((await lookup()).length, 0);
  try {
    for (const user of users) {
      user.password = randomBytes(32).toString("base64url") + "aA1!";
      const created = await createUser({
        email: user.email,
        password: user.password,
        email_confirm: true,
        app_metadata: { nomarion_smoke_run: run },
        user_metadata: { display_name: user.name },
      });
      assert(created.email === user.email && created.id);
      user.id = created.id;
    }
    const rows = await lookup();
    assert(rows.length === 2 && rows.every((r) => r.owned && r.household));
    const [admin, member] = users;
    const household = rows.find((r) => r.id === admin.id)?.household;
    assert(household && rows.some((r) => r.id === member.id));
    // Auth creates one private household per user. Join the second user to
    // the first one's new household as a non-admin with its default app role.
    const [joined] = await sql(`
      with added as (
        insert into public.household_members(household_id,user_id,is_admin)
        select h.id, ${sqlLiteral(member.id)}::uuid, false
        from public.households h where h.id=${sqlLiteral(household)}
          and h.created_by=${sqlLiteral(admin.id)}
          and not exists(select 1 from public.household_members m
            where m.household_id=h.id and m.user_id<>h.created_by)
        returning household_id, user_id
      )
      insert into public.household_member_roles(household_id,user_id,role_id)
      select a.household_id,a.user_id,r.id from added a
        join public.household_roles r on r.household_id=a.household_id and r.is_default
      returning true as joined`);
    assert(joined?.joined);
    await verify({ admin, member, household });
  } finally {
    await cleanup();
  }
}
