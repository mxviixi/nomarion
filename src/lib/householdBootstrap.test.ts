import { describe, expect, it, vi } from "vitest";
import {
  decodeHouseholdBootstrap,
  loadHouseholdBootstrap,
} from "./householdBootstrap";

const response = {
  households: [
    {
      id: "household-a",
      name: "Maple",
      created_by: "user-a",
      created_at: "2026-09-01T00:00:00Z",
    },
  ],
  current_household_id: "household-a",
  members: [
    {
      household_id: "household-a",
      user_id: "user-a",
      is_admin: true,
      joined_at: "2026-09-01T00:00:00Z",
      profile: { id: "user-a", display_name: "Avery" },
    },
  ],
  roles: [
    {
      id: "role-a",
      household_id: "household-a",
      name: "Household",
      is_default: true,
      apps: ["finance", "home"],
    },
  ],
  assignments: [{ user_id: "user-a", role_id: "role-a" }],
};

describe("household bootstrap", () => {
  it("decodes the database response into the provider contract", () => {
    expect(decodeHouseholdBootstrap(response)).toEqual({
      households: response.households,
      currentHouseholdId: "household-a",
      members: response.members,
      roles: response.roles,
      assignments: response.assignments,
    });
  });

  it("loads all household context with one RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: response, error: null });
    await expect(
      loadHouseholdBootstrap("household-a", { rpc }),
    ).resolves.toMatchObject({ currentHouseholdId: "household-a" });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("get_household_bootstrap", {
      p_household_id: "household-a",
    });
  });

  it("rejects malformed or unknown authorization data", () => {
    expect(() =>
      decodeHouseholdBootstrap({ ...response, current_household_id: "other" }),
    ).toThrow(/current household/i);
    expect(() =>
      decodeHouseholdBootstrap({
        ...response,
        roles: [{ ...response.roles[0], apps: ["admin"] }],
      }),
    ).toThrow(/role app/i);
  });

  it("surfaces RPC errors without attempting to decode them", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Authentication required" },
    });
    await expect(loadHouseholdBootstrap(null, { rpc })).rejects.toThrow(
      "Authentication required",
    );
  });
});
