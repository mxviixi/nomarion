import { describe, expect, it } from "vitest";
import {
  APPS,
  LIFE_SPACES,
  groupLifeSpaces,
  lifeOwnershipLabel,
  splitApps,
  visibleApps,
} from "./apps";
describe("app visibility union", () => {
  it("unions duplicate role apps", () =>
    expect(
      visibleApps(["finance", "finance", "travel"]).map((a) => a.id),
    ).toEqual(["finance", "travel"]));
  it("keeps all apps in Other Apps when no roles are assigned", () => {
    const { mine, other } = splitApps([]);
    expect(mine).toEqual([]);
    expect(other).toHaveLength(6);
  });
  it("ignores unknown ids and partitions the registry", () => {
    const { mine, other } = splitApps(["health", "unknown"]);
    expect(mine.map((a) => a.id)).toEqual(["health"]);
    expect(other.map((a) => a.id)).toEqual([
      "home",
      "finance",
      "fitness",
      "travel",
      "design",
    ]);
  });
  it("uses the approved semantic module accents", () => {
    expect(
      Object.fromEntries(APPS.map(({ id, accent }) => [id, accent])),
    ).toEqual({
      home: "home-blue",
      finance: "finance-green",
      health: "health-purple",
      fitness: "fitness-green",
      travel: "travel-blue",
      design: "design-plum",
    });
  });
  it("defines Life independently from legacy navigation roles", () => {
    expect(LIFE_SPACES.map((space) => space.id)).toEqual([
      "fitness",
      "health",
      "finance",
      "travel",
      "home",
      "notes",
    ]);
    expect(groupLifeSpaces().personal.map((space) => space.id)).toEqual([
      "fitness",
      "health",
    ]);
    expect(groupLifeSpaces().plansAndHome.map((space) => space.id)).toEqual([
      "finance",
      "travel",
      "home",
      "notes",
    ]);
    expect(visibleApps([])).toEqual([]);
    expect(LIFE_SPACES).toHaveLength(6);
  });
  it("describes personal, permissioned and household-of-one ownership honestly", () => {
    const byId = Object.fromEntries(
      LIFE_SPACES.map((space) => [space.id, space]),
    );
    expect(lifeOwnershipLabel(byId.fitness, 1)).toBe("Personal to you");
    expect(lifeOwnershipLabel(byId.health, 4)).toBe(
      "Personal · shared only by permission",
    );
    expect(lifeOwnershipLabel(byId.finance, 1)).toBe(
      "Private for now · ready to share",
    );
    expect(lifeOwnershipLabel(byId.notes, 2)).toBe("Household space");
  });
});
