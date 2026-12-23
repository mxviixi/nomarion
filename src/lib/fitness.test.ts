import { describe, expect, it } from "vitest";
import {
  addDays,
  intervalState,
  weekStart,
  newEntry,
  workoutFromPlan,
  repeatWorkout,
  localDate,
} from "./fitness";

describe("fitness calendar", () => {
  it("uses Monday-based weeks across month and year boundaries", () => {
    expect(weekStart("2026-01-04")).toBe("2025-12-29");
    expect(weekStart("2026-01-05")).toBe("2026-01-05");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
  });
});
describe("interval timer", () => {
  const settings = { work: 40, rest: 20, rounds: 3 };
  it("switches phases at exact boundaries without a final rest", () => {
    expect(intervalState(39.9, settings)).toMatchObject({
      phase: "Work",
      remaining: 1,
      round: 1,
    });
    expect(intervalState(40, settings)).toMatchObject({
      phase: "Rest",
      remaining: 20,
    });
    expect(intervalState(60, settings)).toMatchObject({
      phase: "Work",
      remaining: 40,
      round: 2,
    });
    expect(intervalState(160, settings)).toMatchObject({
      phase: "Complete",
      remaining: 0,
      total: 160,
    });
  });
  it("catches up after suspension and handles zero rest and one round", () => {
    expect(intervalState(125, settings)).toMatchObject({
      round: 3,
      remaining: 35,
    });
    expect(intervalState(900, settings).phase).toBe("Complete");
    expect(intervalState(40, { ...settings, rest: 0 })).toMatchObject({
      round: 2,
      remaining: 40,
    });
    expect(intervalState(40, { ...settings, rounds: 1 }).phase).toBe(
      "Complete",
    );
  });
});

describe("daily workout entry", () => {
  it("uses the planned date for past workouts and today for future workouts", () => {
    const past = { ...newEntry("plan", "2000-01-02"), title: "Past workout" };
    const future = {
      ...newEntry("plan", "2199-01-02"),
      title: "Future workout",
    };
    expect(workoutFromPlan(past)).toMatchObject({
      date: past.date,
      source_plan: past.id,
    });
    expect(workoutFromPlan(future)).toMatchObject({
      date: localDate(),
      source_plan: future.id,
    });
  });
  it("repeats details into a new plan without copying completion or version", () => {
    const workout = {
      ...newEntry("workout"),
      title: "Strength",
      details: "Squats 3 × 10",
      version: 4,
      source_plan: "old-plan",
    };
    const repeat = repeatWorkout(workout);
    expect(repeat).toMatchObject({
      kind: "plan",
      title: workout.title,
      details: workout.details,
      minutes: workout.minutes,
      version: 0,
      source_plan: null,
    });
    expect(repeat.id).not.toBe(workout.id);
  });
});
