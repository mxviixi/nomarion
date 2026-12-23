import { describe, expect, it } from "vitest";
import {
  agendaDate,
  AGENDA_SOURCES,
  ALL_AGENDA_SOURCES,
  buildAgendaSnapshot,
  fitnessAgendaItems,
  healthAgendaItems,
  homeAgendaItems,
  inboxAgendaSource,
  prioritizeAgendaItems,
  routineAgendaSource,
  travelAgendaItems,
  type AgendaItem,
  type AgendaSourceResult,
} from "./agenda";
import type { FitnessEntry } from "./fitness";
import type { HealthAppointment, HealthProfile } from "./healthTypes";
import type { HomeData, HomeOccurrence, HomePlan } from "./homeTypes";
import type { Trip } from "./travel";

const context = { today: "2026-09-27", timezone: "America/Chicago" };

function item(
  id: string,
  date: string,
  overrides: Partial<AgendaItem> = {},
): AgendaItem {
  return {
    id,
    source: "home",
    sourceId: id,
    title: id,
    contextLabel: "Home",
    path: `/home/${id}`,
    timing: { kind: "all-day", date },
    status: "open",
    ownership: {
      scope: "household",
      ownerId: null,
      label: "Maple household",
      privacy: "household",
    },
    estimatedMinutes: null,
    ...overrides,
  };
}

describe("shared agenda", () => {
  it("registers Inbox and Routine without changing the legacy enabled set", () => {
    expect(ALL_AGENDA_SOURCES).toEqual([
      "home",
      "fitness",
      "health",
      "travel",
      "inbox",
      "routine",
    ]);
    expect(AGENDA_SOURCES).toEqual(["home", "fitness", "health", "travel"]);
  });

  it("separates overdue, today and future items with explicit reasons", () => {
    const result = buildAgendaSnapshot(
      [
        {
          source: "home",
          state: "loaded",
          items: [
            item("future", "2026-09-28"),
            item("overdue", "2026-09-26"),
            item("today", "2026-09-27"),
          ],
        },
      ],
      context,
      ["home"],
    );

    expect(result.overdue.map((entry) => entry.id)).toEqual(["overdue"]);
    expect(result.today.map((entry) => entry.id)).toEqual(["today"]);
    expect(result.comingUp.map((entry) => entry.id)).toEqual(["future"]);
    expect(result.today[0].priorityReason).toBe("Due 2026-09-27");
    expect(result.allCaughtUpForToday).toBe(false);
  });

  it("filters terminal statuses and keeps ordering stable", () => {
    const open = [
      item("z", "2026-09-27", { title: "Same" }),
      item("a", "2026-09-27", { title: "Same" }),
      item("done", "2026-09-26", { status: "completed" }),
      item("skipped", "2026-09-26", { status: "skipped" }),
      item("cancelled", "2026-09-26", { status: "cancelled" }),
    ];
    expect(
      prioritizeAgendaItems(open, context).map((entry) => entry.id),
    ).toEqual(["a", "z"]);
  });

  it("preserves date-only days and converts timed events in the display zone", () => {
    const allDay = item("all-day", "2026-09-27");
    const timed = item("timed", "2026-09-27", {
      timing: {
        kind: "date-time",
        startsAt: "2026-09-27T01:30:00Z",
        timezone: "UTC",
      },
    });

    expect(agendaDate(allDay, "Pacific/Auckland")).toBe("2026-09-27");
    expect(agendaDate(timed, "America/Chicago")).toBe("2026-09-26");
    expect(agendaDate(timed, "Asia/Tokyo")).toBe("2026-09-27");
  });

  it("does not announce all caught up when any source is incomplete", () => {
    const sources: AgendaSourceResult[] = [
      { source: "home", state: "loaded", items: [] },
      {
        source: "health",
        state: "failed",
        items: [],
        message: "Health is unavailable.",
      },
      { source: "travel", state: "loading", items: [] },
    ];
    const result = buildAgendaSnapshot(sources, context, [
      "home",
      "health",
      "travel",
    ]);

    expect(result.coverageComplete).toBe(false);
    expect(result.allCaughtUpForToday).toBe(false);
    expect(result.incompleteSources.map((source) => source.source)).toEqual([
      "health",
      "travel",
    ]);
  });

  it("does not announce all caught up when an expected source is omitted", () => {
    const result = buildAgendaSnapshot(
      [
        { source: "home", state: "loaded", items: [] },
        {
          source: "fitness",
          state: "loaded",
          items: [item("later", "2026-10-01", { source: "fitness" })],
        },
      ],
      context,
    );
    expect(result.coverageComplete).toBe(false);
    expect(result.allCaughtUpForToday).toBe(false);
    expect(result.missingSources).toEqual(["health", "travel"]);
  });

  it("treats disabled sources separately and completes explicit coverage", () => {
    const result = buildAgendaSnapshot(
      [
        { source: "home", state: "loaded", items: [] },
        { source: "fitness", state: "loaded", items: [] },
        { source: "health", state: "disabled", items: [] },
        { source: "travel", state: "disabled", items: [] },
      ],
      context,
      AGENDA_SOURCES,
    );
    expect(result.coverageComplete).toBe(true);
    expect(result.allCaughtUpForToday).toBe(true);
    expect(result.incompleteSources).toEqual([]);
    expect(result.disabledSources.map((source) => source.source)).toEqual([
      "health",
      "travel",
    ]);
  });
});

describe("agenda source adapters", () => {
  it("maps active Home occurrences and retains household ownership", () => {
    const plan = {
      id: "plan-1",
      title: "Replace filter",
      assignee: "sam",
      paused: false,
      archived_at: null,
    } as HomePlan;
    const occurrence = {
      id: "occurrence-1",
      plan_id: plan.id,
      due_date: "2026-09-27",
      status: "open",
    } as HomeOccurrence;
    const data = {
      plans: [plan],
      occurrences: [occurrence],
    } as HomeData;

    expect(
      homeAgendaItems(data, { householdLabel: "Maple household" }),
    ).toEqual([
      expect.objectContaining({
        id: "home:occurrence-1",
        title: "Replace filter",
        status: "open",
        path: "/apps/home/maintenance/plan-1",
        ownership: {
          scope: "household",
          ownerId: "sam",
          label: "Maple household",
          privacy: "household",
        },
      }),
    ]);
  });

  it("maps only Fitness plans as private scheduled commitments", () => {
    const base = {
      title: "Strength",
      date: "2026-09-27",
      minutes: 35,
      details: "",
      target: 0,
      current: 0,
      unit: "workouts",
      source_plan: null,
      version: 1,
    };
    const entries = [
      { ...base, id: "plan", kind: "plan" },
      { ...base, id: "history", kind: "workout" },
      { ...base, id: "goal", kind: "goal" },
    ] as FitnessEntry[];

    expect(fitnessAgendaItems(entries, { ownerId: "alex" })).toEqual([
      expect.objectContaining({
        id: "fitness:plan",
        estimatedMinutes: 35,
        path: "/apps/fitness",
        ownership: {
          scope: "personal",
          ownerId: "alex",
          label: "Only you",
          privacy: "private",
        },
      }),
    ]);
  });

  it("marks a Fitness plan complete when workout history links to it", () => {
    const plan = {
      id: "plan",
      kind: "plan",
      title: "Strength",
      date: "2026-09-27",
      minutes: 35,
      details: "",
      target: 0,
      current: 0,
      unit: "workouts",
      source_plan: null,
      version: 1,
    } as FitnessEntry;
    const workout = {
      ...plan,
      id: "workout",
      kind: "workout",
      source_plan: plan.id,
    } as FitnessEntry;

    expect(
      fitnessAgendaItems([plan, workout], { ownerId: "alex" })[0].status,
    ).toBe("completed");
  });

  it("maps Health appointment status and keeps its privacy explicit", () => {
    const profile = { id: "profile", owner_id: "alex" } as HealthProfile;
    const appointment = {
      id: "visit",
      profile_id: profile.id,
      title: "Annual physical",
      starts_at: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
      status: "upcoming",
    } as HealthAppointment;

    expect(
      healthAgendaItems([appointment], [profile], { viewerId: "alex" }),
    ).toEqual([
      expect.objectContaining({
        id: "health:visit",
        status: "open",
        ownership: {
          scope: "personal",
          ownerId: "alex",
          label: "Only you",
          privacy: "private",
        },
        path: "/apps/health",
      }),
    ]);
    expect(
      healthAgendaItems([{ ...appointment, status: "completed" }], [profile], {
        viewerId: "alex",
      })[0].status,
    ).toBe("completed");
  });

  it("labels a Health appointment shared with the viewer by permission", () => {
    const profile = { id: "profile", owner_id: "alex" } as HealthProfile;
    const appointment = {
      id: "visit",
      profile_id: profile.id,
      title: "Annual physical",
      starts_at: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
      status: "upcoming",
    } as HealthAppointment;

    expect(
      healthAgendaItems([appointment], [profile], { viewerId: "sam" })[0]
        .ownership,
    ).toEqual({
      scope: "permissioned",
      ownerId: "alex",
      label: "Shared with you by permission",
      privacy: "explicitly-shared",
    });
  });

  it("redacts Health titles while retaining sensitive routing metadata", () => {
    const profile = { id: "profile", owner_id: "alex" } as HealthProfile;
    const appointment = {
      id: "visit",
      profile_id: profile.id,
      version: 3,
      title: "Private specialist name",
      starts_at: "2026-09-27T15:00:00Z",
      timezone: "America/Chicago",
      status: "upcoming",
    } as HealthAppointment;
    const result = healthAgendaItems([appointment], [profile], {
      viewerId: "sam",
    })[0];

    expect(result.title).toBe("Health appointment");
    expect(result.title).not.toContain("specialist");
    expect(result.sourceVersion).toBe(3);
    expect(result.sensitivity).toBe("health");
    expect(result.capabilities).toEqual([]);
  });

  it("maps only participating Travel records and labels sharing", () => {
    const trip = {
      id: "trip",
      owner_id: "alex",
      title: "Lisbon",
      timezone: "Europe/Lisbon",
      shared: true,
      participant_ids: ["alex", "sam"],
      archived: false,
      itinerary: [
        {
          id: "flight",
          title: "Flight",
          date: "2026-10-05",
          time: "08:15",
          kind: "flight",
          details: "",
        },
      ],
    } as Trip;

    expect(
      travelAgendaItems([trip], {
        userId: "alex",
        householdLabel: "Maple household",
      }),
    ).toEqual([
      expect.objectContaining({
        id: "travel:trip:flight",
        contextLabel: "Travel · Lisbon",
        sourceId: "trip:flight",
        path: "/apps/travel",
        timing: {
          kind: "date-time",
          startsAt: "2026-10-05T07:15:00.000Z",
          timezone: "Europe/Lisbon",
        },
        ownership: {
          scope: "household",
          ownerId: "alex",
          label: "Maple household",
          privacy: "explicitly-shared",
        },
      }),
    ]);
    expect(
      travelAgendaItems([trip], {
        userId: "outsider",
        householdLabel: "Maple household",
      }),
    ).toEqual([]);
  });

  it("keeps an untimed Travel item as an all-day trip-local date", () => {
    const trip = {
      id: "trip",
      owner_id: "alex",
      title: "Lisbon",
      timezone: "Europe/Lisbon",
      shared: false,
      participant_ids: ["alex"],
      archived: false,
      itinerary: [
        {
          id: "museum",
          title: "Museum",
          date: "2026-10-05",
          time: "",
          kind: "activity",
          details: "",
        },
      ],
    } as Trip;

    expect(
      travelAgendaItems([trip], {
        userId: "alex",
        householdLabel: "Maple household",
      })[0].timing,
    ).toEqual({ kind: "all-day", date: "2026-10-05" });
  });
});

describe("Inbox and Routine agenda adapters", () => {
  it("maps scheduled Inbox records with explicit capabilities and ownership", () => {
    const result = inboxAgendaSource(
      {
        state: "ready",
        records: [
          {
            id: "inbox-1",
            version: 2,
            title: "Return a package",
            date: "2026-09-27",
            time: null,
            timezone: "America/Chicago",
            visibility: "household",
            ownerId: "alex",
            assigneeId: "sam",
            estimatedMinutes: 15,
            state: "open",
          },
        ],
      },
      { householdLabel: "Maple household" },
    );

    expect(result).toEqual({
      source: "inbox",
      state: "loaded",
      items: [
        expect.objectContaining({
          id: "inbox:inbox-1",
          sourceVersion: 2,
          assigneeId: "sam",
          capabilities: [
            "complete",
            "defer",
            "reschedule",
            "delegate",
            "discard",
          ],
          sensitivity: "standard",
          ownership: {
            scope: "household",
            ownerId: "alex",
            label: "Maple household",
            privacy: "household",
          },
        }),
      ],
    });
  });

  it("keeps unscheduled Inbox records out and reports empty/error/access loss", () => {
    expect(
      inboxAgendaSource(
        {
          state: "ready",
          records: [
            {
              id: "unscheduled",
              version: 1,
              title: "Think about this",
              date: null,
              time: null,
              timezone: "America/Chicago",
              visibility: "personal",
              ownerId: "alex",
              assigneeId: null,
              estimatedMinutes: null,
              state: "open",
            },
          ],
        },
        { householdLabel: "Maple household" },
      ).items,
    ).toEqual([]);
    expect(
      inboxAgendaSource(
        { state: "error", message: "Inbox could not load." },
        { householdLabel: "Maple household" },
      ),
    ).toEqual({
      source: "inbox",
      state: "error",
      items: [],
      message: "Inbox could not load.",
    });
    expect(
      inboxAgendaSource(
        { state: "access-loss" },
        { householdLabel: "Maple household" },
      ).message,
    ).toBe("Inbox access is unavailable.");
  });

  it("maps open Routine runs and excludes templates, deferred and completed work", () => {
    const result = routineAgendaSource(
      {
        state: "ready",
        records: [
          {
            id: "run-open",
            version: 4,
            routineId: "morning",
            title: "Morning reset",
            date: "2026-09-27",
            timezone: "America/Chicago",
            visibility: "personal",
            ownerId: "alex",
            estimatedMinutes: 15,
            state: "open",
          },
          {
            id: "run-deferred",
            version: 2,
            routineId: "evening",
            title: "Evening reset",
            date: "2026-09-27",
            timezone: "America/Chicago",
            visibility: "personal",
            ownerId: "alex",
            estimatedMinutes: 10,
            state: "deferred",
          },
          {
            id: "run-complete",
            version: 3,
            routineId: "lunch",
            title: "Lunch reset",
            date: "2026-09-27",
            timezone: "America/Chicago",
            visibility: "personal",
            ownerId: "alex",
            estimatedMinutes: 5,
            state: "complete",
          },
        ],
      },
      { householdLabel: "Maple household" },
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        id: "routine:run-open",
        sourceVersion: 4,
        capabilities: ["complete", "defer"],
      }),
    ]);

    expect(
      routineAgendaSource(
        { state: "ready", records: [] },
        { householdLabel: "Maple household" },
      ),
    ).toEqual({ source: "routine", state: "loaded", items: [] });
    expect(
      routineAgendaSource(
        { state: "error", message: "Routines could not load." },
        { householdLabel: "Maple household" },
      ).message,
    ).toBe("Routines could not load.");
    expect(
      routineAgendaSource(
        { state: "access-loss" },
        { householdLabel: "Maple household" },
      ).message,
    ).toBe("Routines access is unavailable.");
  });
});
