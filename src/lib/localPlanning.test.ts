import { describe, expect, it } from "vitest";
import type { PlanningSourceReference, RoutineTemplate } from "./dailyPlanning";
import {
  createLocalPlanningService,
  parseLocalRoutinePersistence,
} from "./localPlanning";

function source(
  key: string,
  overrides: Partial<PlanningSourceReference> = {},
): PlanningSourceReference {
  return {
    key,
    source: "home",
    sourceId: key,
    sourceVersion: 1,
    accessible: true,
    state: "open",
    allowedRecoveryActions: ["keep-today", "reschedule", "waiting", "discard"],
    ...overrides,
  };
}

function routine(overrides: Partial<RoutineTemplate> = {}): RoutineTemplate {
  return {
    id: "morning",
    version: 1,
    title: "Morning reset",
    timezone: "America/Chicago",
    visibility: "personal",
    estimatedMinutes: 15,
    recurrence: { kind: "daily" },
    steps: [{ id: "plan", title: "Review Today" }],
    archived: false,
    ...overrides,
  };
}

describe("local planning service", () => {
  it("publishes immutable snapshots for changes and unsubscribes cleanly", () => {
    const service = createLocalPlanningService({
      clock: () => new Date("2026-09-27T12:00:00Z"),
      timezone: "America/Chicago",
    });
    const snapshots: Readonly<ReturnType<typeof service.getSnapshot>>[] = [];
    const unsubscribe = service.subscribe((snapshot) =>
      snapshots.push(snapshot),
    );

    service.setCapacity({
      requestId: "capacity-1",
      capacity: { maxItems: 3, maxMinutes: 90 },
    });
    expect(snapshots).toHaveLength(1);
    expect(Object.isFrozen(snapshots[0])).toBe(true);
    expect(Object.isFrozen(snapshots[0].capacity)).toBe(true);
    expect(snapshots[0].capacity).toEqual({ maxItems: 3, maxMinutes: 90 });

    unsubscribe();
    service.setCapacity({
      requestId: "capacity-2",
      capacity: { maxItems: 2, maxMinutes: 60 },
    });
    expect(snapshots).toHaveLength(1);
  });

  it("replays stable requests without publishing duplicate changes", () => {
    const service = createLocalPlanningService({
      clock: () => new Date("2026-09-27T12:00:00Z"),
      timezone: "America/Chicago",
    });
    let calls = 0;
    service.subscribe(() => calls++);
    const command = {
      requestId: "recover",
      action: "discard" as const,
      sourceKeys: ["home:item"],
      today: "2026-09-27",
    };

    expect(service.applyRecovery([source("home:item")], command).replayed).toBe(
      false,
    );
    expect(service.applyRecovery([source("home:item")], command).replayed).toBe(
      true,
    );
    expect(calls).toBe(1);
    expect(service.getSnapshot().preferences["home:item"].discarded).toBe(true);
  });

  it("resets capacity and all locally coordinated state", () => {
    const service = createLocalPlanningService({
      clock: () => new Date("2026-09-27T12:00:00Z"),
      timezone: "America/Chicago",
      initialCapacity: { maxItems: 4, maxMinutes: 120 },
    });
    service.setCapacity({
      requestId: "capacity",
      capacity: { maxItems: 1, maxMinutes: 20 },
    });
    service.saveRoutine({ requestId: "routine", template: routine() });
    service.refresh([]);

    const reset = service.reset();
    expect(reset.capacity).toEqual({ maxItems: 4, maxMinutes: 120 });
    expect(reset.routineTemplates).toEqual({});
    expect(reset.routineRuns).toEqual({});
    expect(reset.preferences).toEqual({});
    expect(reset.reminders).toEqual({});
  });

  it("generates one routine run per routine-local date across DST", () => {
    let now = new Date("2026-03-08T05:30:00Z");
    const service = createLocalPlanningService({
      clock: () => now,
      timezone: "America/Chicago",
    });
    service.saveRoutine({ requestId: "routine", template: routine() });

    service.refresh([]);
    service.refresh([]);
    expect(Object.keys(service.getSnapshot().routineRuns)).toEqual([
      "morning:2026-03-07",
    ]);

    now = new Date("2026-03-08T08:30:00Z");
    service.refresh([]);
    expect(Object.keys(service.getSnapshot().routineRuns)).toEqual([
      "morning:2026-03-07",
      "morning:2026-03-08",
    ]);
  });

  it("restores a completed fictional run without generating a duplicate", () => {
    const first = createLocalPlanningService({
      clock: () => new Date("2026-09-27T18:00:00Z"),
      timezone: "America/Chicago",
    });
    first.saveRoutine({ requestId: "routine", template: routine() });
    first.refresh([]);
    const run = Object.values(first.getSnapshot().routineRuns)[0];
    first.applyRoutine({
      requestId: "complete",
      action: "complete",
      runId: run.id,
    });
    const saved = parseLocalRoutinePersistence({
      version: 1,
      routineTemplates: first.getSnapshot().routineTemplates,
      routineRuns: first.getSnapshot().routineRuns,
    });
    expect(saved).not.toBeNull();

    const reloaded = createLocalPlanningService({
      clock: () => new Date("2026-09-27T18:00:00Z"),
      timezone: "America/Chicago",
      initialRoutines: saved!,
    });
    reloaded.refresh([]);
    expect(Object.values(reloaded.getSnapshot().routineRuns)).toEqual([
      expect.objectContaining({ id: run.id, state: "complete" }),
    ]);
  });

  it("rejects malformed fictional routine persistence", () => {
    expect(
      parseLocalRoutinePersistence({
        version: 1,
        routineTemplates: {},
        routineRuns: { leaked: { title: "incomplete" } },
      }),
    ).toBeNull();
  });

  it("derives due reminders from the injected clock and clears them on access loss", () => {
    let now = new Date("2026-09-27T14:59:00Z");
    const service = createLocalPlanningService({
      clock: () => now,
      timezone: "America/Chicago",
    });
    service.applyReminder([source("health:visit")], {
      requestId: "reminder",
      action: "schedule",
      reminderId: "visit-reminder",
      sourceKey: "health:visit",
      dueAt: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
    });
    expect(service.refresh([source("health:visit")]).dueReminderIds).toEqual(
      [],
    );

    now = new Date("2026-09-27T15:00:00Z");
    expect(service.refresh([source("health:visit")]).dueReminderIds).toEqual([
      "visit-reminder",
    ]);

    const inaccessible = service.refresh([
      source("health:visit", { accessible: false }),
    ]);
    expect(inaccessible.dueReminderIds).toEqual([]);
    expect(inaccessible.reminders["visit-reminder"]).toEqual(
      expect.objectContaining({
        sourceKey: "health:visit",
        status: "cleared",
        clearedReason: "Access unavailable.",
      }),
    );
    expect(JSON.stringify(inaccessible)).not.toContain("Annual physical");
  });

  it("keeps source records external and skips missing reminder references", () => {
    const service = createLocalPlanningService({
      clock: () => new Date("2026-09-27T12:00:00Z"),
      timezone: "America/Chicago",
    });
    const result = service.applyReminder([], {
      requestId: "missing",
      action: "schedule",
      reminderId: "missing-reminder",
      sourceKey: "home:missing",
      dueAt: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
    });
    expect(result.receipt.state).toBe("skipped");
    expect(service.getSnapshot().reminders).toEqual({});
  });
});
