import type { AppId } from "./apps";
import { supabase } from "./supabase";
import type { Household, Membership, Role } from "./types";

export type HouseholdAssignment = { user_id: string; role_id: string };

export type HouseholdBootstrap = {
  households: Household[];
  currentHouseholdId: string | null;
  members: Membership[];
  roles: Role[];
  assignments: HouseholdAssignment[];
};

type BootstrapRpcClient = {
  rpc: (
    name: "get_household_bootstrap",
    args: { p_household_id: string | null },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const appIds = new Set<AppId>([
  "home",
  "finance",
  "health",
  "fitness",
  "travel",
  "design",
]);

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid household bootstrap ${label}.`);
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new Error(`Invalid household bootstrap ${label}.`);
  return value;
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean")
    throw new Error(`Invalid household bootstrap ${label}.`);
  return value;
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value))
    throw new Error(`Invalid household bootstrap ${label}.`);
  return value;
}

export function decodeHouseholdBootstrap(value: unknown): HouseholdBootstrap {
  const root = object(value, "response");
  const households = array(root.households, "households").map((item) => {
    const row = object(item, "household");
    return {
      id: string(row.id, "household id"),
      name: string(row.name, "household name"),
      created_by: string(row.created_by, "household creator"),
      created_at: string(row.created_at, "household creation date"),
    };
  });
  const currentHouseholdId =
    root.current_household_id === null
      ? null
      : string(root.current_household_id, "current household id");
  const members = array(root.members, "members").map((item) => {
    const row = object(item, "member");
    const profile = object(row.profile, "member profile");
    return {
      household_id: string(row.household_id, "member household id"),
      user_id: string(row.user_id, "member user id"),
      is_admin: boolean(row.is_admin, "member administrator flag"),
      joined_at: string(row.joined_at, "member join date"),
      profile: {
        id: string(profile.id, "profile id"),
        display_name:
          profile.display_name === null
            ? null
            : string(profile.display_name, "profile display name"),
      },
    };
  });
  const roles = array(root.roles, "roles").map((item) => {
    const row = object(item, "role");
    const apps = array(row.apps, "role apps").map((app) => {
      const id = string(app, "role app");
      if (!appIds.has(id as AppId))
        throw new Error("Invalid household bootstrap role app.");
      return id as AppId;
    });
    return {
      id: string(row.id, "role id"),
      household_id: string(row.household_id, "role household id"),
      name: string(row.name, "role name"),
      is_default: boolean(row.is_default, "role default flag"),
      apps,
    };
  });
  const assignments = array(root.assignments, "assignments").map((item) => {
    const row = object(item, "assignment");
    return {
      user_id: string(row.user_id, "assignment user id"),
      role_id: string(row.role_id, "assignment role id"),
    };
  });

  if (
    currentHouseholdId !== null &&
    !households.some((household) => household.id === currentHouseholdId)
  ) {
    throw new Error("Invalid household bootstrap current household.");
  }
  return { households, currentHouseholdId, members, roles, assignments };
}

export async function loadHouseholdBootstrap(
  preferredHouseholdId: string | null,
  client: BootstrapRpcClient | null = supabase,
): Promise<HouseholdBootstrap> {
  if (!client) throw new Error("Household service is unavailable.");
  const { data, error } = await client.rpc("get_household_bootstrap", {
    p_household_id: preferredHouseholdId,
  });
  if (error) throw new Error(error.message);
  return decodeHouseholdBootstrap(data);
}
