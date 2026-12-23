import { describe, expect, it } from "vitest";
import type { PrioritizedAgendaItem } from "./agenda";
import {
  applyRecoveryCommand,
  applyReminderCommand,
  applyRoutineRunCommand,
  buildDailyPlan,
  emptyRecoveryState,
  emptyReminderState,
  emptyRoutineState,
  eligibleDailyItems,
  ensureRoutineRun,
  explicitWaitingItems,
  refreshReminder,
  reminderLocalDate,
  recoveryTrigger,
  routineDate,
  selectNext,
  type PlanningSourceReference,
  type RoutineTemplate,
} from "./dailyPlanning";

function agendaItem(
  id: string,
  priority: PrioritizedAgendaItem["priority"],
  estimatedMinutes: number | null = 20,
): PrioritizedAgendaItem {
  return {
    id,
    source: "home",
    sourceId: id,
    title: id,
    contextLabel: "Home",
    path: `/home/${id}`,
    timing: { kind: "all-day", date: "2026-09-27" },
    status: "open",
    ownership: {
      scope: "household",
      ownerId: null,
      label: "Household",
      privacy: "household",
    },
    estimatedMinutes,
    agendaDate: "2026-09-27",
    priority,
    priorityReason: "Test fixture",
  };
}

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

describe("daily capacity and Next", () => {
  it("moves capacity overflow to Later", () => {
    const plan = buildDailyPlan(
      [
        agendaItem("one", "overdue", 30),
        agendaItem("two", "today", 40),
        agendaItem("three", "today", 10),
      ],
      { maxItems: 2, maxMinutes: 60 },
    );
    expect(plan.now.map((item) => item.id)).toEqual(["one", "three"]);
    expect(plan.later.map((item) => item.id)).toEqual(["two"]);
    expect(plan.plannedMinutes).toBe(40);
    expect(plan.capacityExceeded).toBe(false);
    expect(selectNext(plan).reason).toBe("This is the earliest overdue item.");
  });

  it("honors an explicit pinned override and explains overflow", () => {
    const plan = buildDailyPlan(
      [agendaItem("overdue", "overdue", 30), agendaItem("focus", "today", 50)],
      { maxItems: 1, maxMinutes: 20 },
      "focus",
    );
    expect(plan.now.map((item) => item.id)).toEqual(["focus"]);
    expect(plan.later.map((item) => item.id)).toEqual(["overdue"]);
    expect(plan.capacityExceeded).toBe(true);
    expect(selectNext(plan, "focus").reason).toBe(
      "You pinned this as today's focus.",
    );
  });

  it("returns no recommendation after terminal items are filtered", () => {
    const complete = {
      ...agendaItem("done", "today"),
      status: "completed" as const,
    };
    expect(
      selectNext(buildDailyPlan([complete], { maxItems: 3, maxMinutes: 60 }))
        .item,
    ).toBeNull();
  });

  it("filters discarded, waiting and future-deferred preferences", () => {
    const items = [
      agendaItem("discarded", "overdue"),
      agendaItem("waiting", "overdue"),
      agendaItem("deferred", "overdue"),
      agendaItem("ready", "today"),
    ];
    expect(
      eligibleDailyItems(
        items,
        {
          discarded: {
            sourceKey: "discarded",
            pinnedDate: null,
            deferUntil: null,
            waiting: false,
            discarded: true,
          },
          waiting: {
            sourceKey: "waiting",
            pinnedDate: null,
            deferUntil: null,
            waiting: true,
            discarded: false,
          },
          deferred: {
            sourceKey: "deferred",
            pinnedDate: null,
            deferUntil: "2026-09-28",
            waiting: false,
            discarded: false,
          },
        },
        "2026-09-27",
      ).map((item) => item.id),
    ).toEqual(["ready"]);
  });

  it("keeps explicit Waiting separate from capacity overflow", () => {
    const waiting = agendaItem("waiting", "overdue", 10);
    const overflow = agendaItem("overflow", "today", 40);
    const preferences = {
      waiting: {
        sourceKey: "waiting",
        pinnedDate: null,
        deferUntil: null,
        waiting: true,
        discarded: false,
      },
    };

    expect(explicitWaitingItems([waiting, overflow], preferences)).toEqual([
      waiting,
    ]);
    const plan = buildDailyPlan(
      eligibleDailyItems([waiting, overflow], preferences, "2026-09-27"),
      { maxItems: 1, maxMinutes: 20 },
    );
    expect(plan.now).toEqual([]);
    expect(plan.later).toEqual([overflow]);
  });

  it("offers recovery for a backlog or a seven-day return", () => {
    expect(
      recoveryTrigger(2, null, new Date("2026-09-27T12:00:00Z")).offer,
    ).toBe(true);
    expect(
      recoveryTrigger(
        0,
        new Date("2026-09-20T12:00:00Z"),
        new Date("2026-09-27T12:00:00Z"),
      ).offer,
    ).toBe(true);
    expect(
      recoveryTrigger(
        1,
        new Date("2026-09-26T12:00:00Z"),
        new Date("2026-09-27T12:00:00Z"),
      ).offer,
    ).toBe(false);
  });
});

describe("bulk overdue recovery", () => {
  it("applies supported items and safely skips missing, inaccessible and closed sources", () => {
    const result = applyRecoveryCommand(
      emptyRecoveryState(),
      [
        source("open"),
        source("private", { accessible: false }),
        source("done", { state: "complete" }),
      ],
      {
        requestId: "recover-1",
        action: "reschedule",
        sourceKeys: ["open", "private", "done", "missing"],
        today: "2026-09-27",
        rescheduleDate: "2026-10-01",
      },
    );
    expect(result.receipt.steps.map((step) => step.state)).toEqual([
      "confirmed",
      "skipped",
      "skipped",
      "skipped",
    ]);
    expect(result.state.preferences.open.deferUntil).toBe("2026-10-01");
    expect(result.state.preferences.private).toBeUndefined();
  });

  it("replays the same request without applying it twice", () => {
    const command = {
      requestId: "recover-1",
      action: "discard" as const,
      sourceKeys: ["open", "open"],
      today: "2026-09-27",
    };
    const first = applyRecoveryCommand(
      emptyRecoveryState(),
      [source("open")],
      command,
    );
    const replay = applyRecoveryCommand(first.state, [source("open")], command);
    expect(first.receipt.steps).toHaveLength(1);
    expect(replay.replayed).toBe(true);
    expect(replay.state).toBe(first.state);
  });

  it("supports keep-today and waiting as separate, reviewable preferences", () => {
    const kept = applyRecoveryCommand(emptyRecoveryState(), [source("open")], {
      requestId: "keep",
      action: "keep-today",
      sourceKeys: ["open"],
      today: "2026-09-27",
    });
    const waiting = applyRecoveryCommand(kept.state, [source("open")], {
      requestId: "wait",
      action: "waiting",
      sourceKeys: ["open"],
      today: "2026-09-27",
    });
    expect(waiting.state.preferences.open).toEqual(
      expect.objectContaining({ pinnedDate: "2026-09-27", waiting: true }),
    );
  });
});

const routine: RoutineTemplate = {
  id: "morning",
  version: 1,
  title: "Morning reset",
  timezone: "America/Chicago",
  visibility: "personal",
  estimatedMinutes: 15,
  recurrence: { kind: "daily" },
  steps: [
    { id: "water", title: "Drink water" },
    { id: "plan", title: "Review Today" },
  ],
  archived: false,
};

describe("routine runs", () => {
  it("uses routine-local dates across the spring DST boundary", () => {
    expect(routineDate(routine, new Date("2026-03-08T05:30:00Z"))).toBe(
      "2026-03-07",
    );
    expect(routineDate(routine, new Date("2026-03-08T08:30:00Z"))).toBe(
      "2026-03-08",
    );
  });

  it("creates only one run per routine date across retries and request IDs", () => {
    const first = ensureRoutineRun(
      emptyRoutineState(),
      routine,
      "2026-09-27",
      "run-1",
    );
    const replay = ensureRoutineRun(
      first.state,
      routine,
      "2026-09-27",
      "run-1",
    );
    const secondRequest = ensureRoutineRun(
      replay.state,
      routine,
      "2026-09-27",
      "run-2",
    );
    expect(Object.keys(secondRequest.state.runs)).toEqual([
      "morning:2026-09-27",
    ]);
    expect(replay.replayed).toBe(true);
    expect(secondRequest.receipt.state).toBe("existing");
  });

  it("copies the template so later edits do not rewrite an existing run", () => {
    const first = ensureRoutineRun(
      emptyRoutineState(),
      routine,
      "2026-09-27",
      "run-1",
    );
    const edited = {
      ...routine,
      version: 2,
      steps: [{ id: "new", title: "New step" }],
    };
    const existing = ensureRoutineRun(
      first.state,
      edited,
      "2026-09-27",
      "run-2",
    );
    expect(existing.state.runs["morning:2026-09-27"].steps).toEqual([
      { id: "water", title: "Drink water", complete: false },
      { id: "plan", title: "Review Today", complete: false },
    ]);
  });

  it("completes steps idempotently and closes the run after its last step", () => {
    const generated = ensureRoutineRun(
      emptyRoutineState(),
      routine,
      "2026-09-27",
      "generate",
    );
    const first = applyRoutineRunCommand(generated.state, {
      requestId: "step-1",
      action: "complete-step",
      runId: "morning:2026-09-27",
      stepId: "water",
    });
    const replay = applyRoutineRunCommand(first.state, {
      requestId: "step-1",
      action: "complete-step",
      runId: "morning:2026-09-27",
      stepId: "water",
    });
    const last = applyRoutineRunCommand(replay.state, {
      requestId: "step-2",
      action: "complete-step",
      runId: "morning:2026-09-27",
      stepId: "plan",
    });
    expect(replay.replayed).toBe(true);
    expect(last.state.runs["morning:2026-09-27"].state).toBe("complete");
  });

  it("supports whole-run deferral and safely skips a missing run", () => {
    const missing = applyRoutineRunCommand(emptyRoutineState(), {
      requestId: "missing",
      action: "defer",
      runId: "unknown:2026-09-27",
    });
    expect(missing.receipt.state).toBe("skipped");

    const generated = ensureRoutineRun(
      missing.state,
      routine,
      "2026-09-27",
      "generate",
    );
    const deferred = applyRoutineRunCommand(generated.state, {
      requestId: "defer",
      action: "defer",
      runId: "morning:2026-09-27",
    });
    expect(deferred.state.runs["morning:2026-09-27"].state).toBe("deferred");
  });
});

describe("in-app reminders", () => {
  it("moves scheduled and snoozed reminders to due by absolute time", () => {
    const scheduled = applyReminderCommand(
      emptyReminderState(),
      [source("home:item")],
      {
        requestId: "schedule",
        action: "schedule",
        reminderId: "reminder",
        sourceKey: "home:item",
        dueAt: "2026-11-01T01:30:00-05:00",
        timezone: "America/Chicago",
      },
    );
    const reminder = scheduled.state.reminders.reminder;
    expect(
      refreshReminder(
        reminder,
        source("home:item"),
        new Date("2026-11-01T06:29:59Z"),
      ).status,
    ).toBe("scheduled");
    expect(
      refreshReminder(
        reminder,
        source("home:item"),
        new Date("2026-11-01T06:30:00Z"),
      ).status,
    ).toBe("due");
    expect(reminderLocalDate(reminder)).toBe("2026-11-01");

    const snoozed = applyReminderCommand(
      scheduled.state,
      [source("home:item")],
      {
        requestId: "snooze",
        action: "snooze",
        reminderId: "reminder",
        dueAt: "2026-11-01T01:30:00-06:00",
        timezone: "America/Chicago",
      },
    );
    expect(snoozed.state.reminders.reminder.status).toBe("snoozed");
    expect(
      refreshReminder(
        snoozed.state.reminders.reminder,
        source("home:item"),
        new Date("2026-11-01T07:30:00Z"),
      ).status,
    ).toBe("due");
  });

  it("clears reminders without exposing missing, inaccessible or completed sources", () => {
    const reminder = {
      id: "reminder",
      sourceKey: "health:visit",
      sourceVersion: 1,
      dueAt: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
      status: "scheduled" as const,
      clearedReason: null,
    };
    expect(refreshReminder(reminder, undefined, new Date()).status).toBe(
      "cleared",
    );
    expect(
      refreshReminder(
        reminder,
        source("health:visit", { accessible: false }),
        new Date(),
      ).clearedReason,
    ).toBe("Access unavailable.");
    expect(
      refreshReminder(
        reminder,
        source("health:visit", { state: "complete" }),
        new Date(),
      ).status,
    ).toBe("cleared");
    expect(
      refreshReminder(
        reminder,
        source("health:visit", { sourceVersion: 2 }),
        new Date(),
      ).clearedReason,
    ).toBe("Source changed.");
  });

  it("replays exact schedule retries and rejects request identity reuse", () => {
    const command = {
      requestId: "schedule",
      action: "schedule" as const,
      reminderId: "reminder",
      sourceKey: "home:item",
      dueAt: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
    };
    const first = applyReminderCommand(
      emptyReminderState(),
      [source("home:item")],
      command,
    );
    expect(
      applyReminderCommand(first.state, [source("home:item")], command)
        .replayed,
    ).toBe(true);
    expect(() =>
      applyReminderCommand(first.state, [source("home:item")], {
        ...command,
        dueAt: "2026-09-27T16:00:00Z",
      }),
    ).toThrow(/already used/);
  });
});
