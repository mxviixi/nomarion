import { describe, expect, it } from "vitest";
import {
  addHomeDate,
  homeScheduleFrequency,
  homeToday,
  nextHomeDate,
} from "./homeSchedule";
import type { HomeOccurrence, HomePlan } from "./homeTypes";
const plan = {
  repeat_unit: "months",
  repeat_every: 1,
  repeat_mode: "fixed",
  anchor: "2026-01-31",
} as HomePlan;
const occurrence = {
  nominal_date: "2026-01-31",
  due_date: "2026-02-10",
} as HomeOccurrence;
describe("Home calendar boundaries", () => {
  it("clamps from the original month/year anchor", () => {
    expect(addHomeDate("2026-01-31", "months", 1)).toBe("2026-02-28");
    expect(addHomeDate("2026-01-31", "months", 2)).toBe("2026-03-31");
    expect(addHomeDate("2024-02-29", "years", 1)).toBe("2025-02-28");
    expect(addHomeDate("2024-02-29", "years", 4)).toBe("2028-02-29");
  });
  it("preserves fixed anchors after snoozes, early work and missed months", () => {
    expect(nextHomeDate(plan, occurrence, "2026-02-10")).toBe("2026-02-28");
    expect(nextHomeDate(plan, occurrence, "2026-01-20")).toBe("2026-02-28");
    expect(nextHomeDate(plan, occurrence, "2026-04-15")).toBe("2026-04-30");
  });
  it("completion repeats use performed date; skipping uses nominal due date", () => {
    const p = { ...plan, repeat_mode: "completion" as const, repeat_every: 3 };
    expect(nextHomeDate(p, occurrence, "2026-02-02")).toBe("2026-05-02");
    expect(nextHomeDate(p, occurrence, "2026-02-02", true)).toBe("2026-04-30");
    expect(
      nextHomeDate({ ...p, repeat_unit: "none" }, occurrence, "2026-02-02"),
    ).toBeNull();
  });
  it("uses household-local today across midnight and daylight saving boundaries", () => {
    expect(homeToday("America/Chicago", new Date("2026-09-13T02:00:00Z"))).toBe(
      "2026-09-12",
    );
    expect(homeToday("Asia/Tokyo", new Date("2026-09-13T02:00:00Z"))).toBe(
      "2026-09-13",
    );
    expect(addHomeDate("2026-03-07", "days", 2)).toBe("2026-03-09");
  });
  it("groups plans by maintenance frequency", () => {
    expect(
      homeScheduleFrequency({ repeat_unit: "days", repeat_every: 2 }),
    ).toBe("daily");
    expect(
      homeScheduleFrequency({ repeat_unit: "weeks", repeat_every: 2 }),
    ).toBe("weekly");
    expect(
      homeScheduleFrequency({ repeat_unit: "months", repeat_every: 1 }),
    ).toBe("monthly");
    expect(
      homeScheduleFrequency({ repeat_unit: "months", repeat_every: 3 }),
    ).toBe("quarterly");
    expect(
      homeScheduleFrequency({ repeat_unit: "years", repeat_every: 1 }),
    ).toBe("yearly");
    expect(
      homeScheduleFrequency({ repeat_unit: "none", repeat_every: 1 }),
    ).toBe("one-time");
  });
});
