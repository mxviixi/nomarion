import { describe, expect, it } from "vitest";
import type { FitnessEntry } from "./fitness";
import type { HealthData, HealthService } from "./healthTypes";
import type { HomeData, HomeService } from "./homeTypes";
import type { Trip } from "./travel";
import {
  ConnectedAgendaAccessLossError,
  createConnectedAgendaCoordinator,
  type ConnectedAgendaContext,
  type ConnectedAgendaServices,
} from "./connectedAgenda";

const context: ConnectedAgendaContext = {
  householdId: "household-a",
  householdLabel: "Maple household",
  userId: "alex",
  viewerId: "alex",
  healthProfileId: "profile-a",
  timezone: "America/Chicago",
};

function homeData(title = "Replace filter"): HomeData {
  return {
    settings: { timezone: "America/Chicago", currency: "USD", version: 1 },
    items: [],
    plans: [
      {
        id: "plan",
        household_id: "household-a",
        kind: "maintenance",
        title,
        item_id: null,
        location: "",
        instructions: "",
        assignee: "alex",
        repeat_unit: "none",
        repeat_every: 1,
        repeat_mode: "fixed",
        anchor: null,
        quantity: 0,
        paused: false,
        archived_at: null,
        version: 1,
      },
    ],
    occurrences: [
      {
        id: "occurrence",
        household_id: "household-a",
        plan_id: "plan",
        sequence: 1,
        nominal_date: "2026-09-27",
        due_date: "2026-09-27",
        status: "open",
        version: 1,
      },
    ],
    supplies: [],
    events: [],
    movements: [],
  };
}

function healthData(owner = "alex"): HealthData {
  return {
    profiles: [
      {
        id: "profile-a",
        owner_id: owner,
        display_name: "Private name",
        timezone: "America/Chicago",
        consent_version: "1",
        adult_attested_at: "2026-01-01T00:00:00Z",
        version: 1,
      },
    ],
    grants: [],
    observations: [],
    records: [],
    appointments: [
      {
        id: "appointment",
        profile_id: "profile-a",
        title: "Sensitive cardiology follow-up",
        clinician: "Private clinician",
        facility: "Private facility",
        starts_at: "2026-09-27T15:00:00Z",
        timezone: "America/Chicago",
        status: "upcoming",
        reason: "Private reason",
        preparation: "Private preparation",
        visit_note: "",
        version: 1,
      },
    ],
  };
}

function trip(participants = ["alex"]): Trip {
  return {
    id: "trip",
    household_id: "household-a",
    owner_id: "alex",
    version: 1,
    title: "Lisbon",
    start_date: "2026-09-27",
    end_date: "2026-09-30",
    timezone: "Europe/Lisbon",
    shared: true,
    participant_ids: participants,
    itinerary: [
      {
        id: "flight",
        title: "Flight",
        date: "2026-09-27",
        time: "08:15",
        kind: "flight",
        details: "",
      },
    ],
    packing: [],
    archived: false,
  };
}

function services(
  overrides: Partial<ConnectedAgendaServices> = {},
): ConnectedAgendaServices {
  return {
    home: {
      load: async () => homeData(),
      subscribe: () => () => undefined,
    },
    fitness: {
      load: async () => [
        {
          id: "workout",
          version: 1,
          kind: "plan",
          title: "Strength",
          date: "2026-09-27",
          minutes: 30,
          details: "",
          target: 0,
          current: 0,
          unit: "workouts",
          source_plan: null,
        } satisfies FitnessEntry,
      ],
    },
    health: {
      load: async () => healthData(),
    } as Pick<HealthService, "load">,
    travel: { list: async () => [trip()] },
    inbox: {
      read: async () => ({
        state: "ready",
        records: [
          {
            id: "inbox",
            version: 1,
            title: "Return package",
            date: "2026-09-27",
            time: null,
            timezone: "America/Chicago",
            visibility: "personal",
            ownerId: "alex",
            assigneeId: null,
            estimatedMinutes: 10,
            state: "open",
          },
        ],
      }),
    },
    routine: {
      read: async () => ({
        state: "ready",
        records: [
          {
            id: "run",
            version: 1,
            routineId: "morning",
            title: "Morning reset",
            date: "2026-09-27",
            timezone: "America/Chicago",
            visibility: "personal",
            ownerId: "alex",
            estimatedMinutes: 15,
            state: "open",
          },
        ],
      }),
    },
    ...overrides,
  };
}

function coordinator(serviceOverrides: Partial<ConnectedAgendaServices> = {}) {
  return createConnectedAgendaCoordinator({
    services: services(serviceOverrides),
    clock: () => new Date("2026-09-27T18:00:00Z"),
  });
}

describe("connected agenda coordinator", () => {
  it("loads all six enabled sources into one snapshot", async () => {
    const result = await coordinator().refresh(context);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(
      result.sources.map((source) => [source.source, source.state]),
    ).toEqual([
      ["home", "loaded"],
      ["fitness", "loaded"],
      ["health", "loaded"],
      ["travel", "loaded"],
      ["inbox", "loaded"],
      ["routine", "loaded"],
    ]);
    expect(
      [...result.snapshot.overdue, ...result.snapshot.today].map(
        (item) => item.source,
      ),
    ).toEqual(
      expect.arrayContaining([
        "home",
        "fitness",
        "health",
        "travel",
        "inbox",
        "routine",
      ]),
    );
    expect(result.snapshot.coverageComplete).toBe(true);
  });

  it("keeps other source records when one source errors and never reports caught up", async () => {
    const result = await coordinator({
      health: {
        load: async () => Promise.reject(new Error("SECRET_BACKEND_ERROR")),
      },
    }).refresh(context);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.sources.find((source) => source.source === "health")).toEqual(
      {
        source: "health",
        state: "error",
        items: [],
        message: "health could not be loaded.",
      },
    );
    expect(result.snapshot.today.some((item) => item.source === "home")).toBe(
      true,
    );
    expect(result.snapshot.coverageComplete).toBe(false);
    expect(result.snapshot.allCaughtUpForToday).toBe(false);
    expect(JSON.stringify(result)).not.toContain("SECRET_BACKEND_ERROR");
  });

  it("distinguishes disabled, unavailable and access-loss sources", async () => {
    const connected = createConnectedAgendaCoordinator({
      services: services({
        routine: undefined,
        inbox: {
          read: async () => {
            throw new ConnectedAgendaAccessLossError();
          },
        },
      }),
      flags: { travel: false },
      clock: () => new Date("2026-09-27T18:00:00Z"),
    });
    const result = await connected.refresh(context);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(
      result.sources.find((source) => source.source === "travel")?.state,
    ).toBe("disabled");
    expect(
      result.sources.find((source) => source.source === "routine")?.state,
    ).toBe("unavailable");
    expect(
      result.sources.find((source) => source.source === "inbox")?.state,
    ).toBe("access-loss");
    expect(result.snapshot.allCaughtUpForToday).toBe(false);
  });

  it("suppresses a stale household/account load after context changes", async () => {
    let resolveFirst: ((value: HomeData) => void) | undefined;
    const home: Pick<HomeService, "load" | "subscribe"> = {
      load: (household) =>
        household === "household-a"
          ? new Promise((resolve) => {
              resolveFirst = resolve;
            })
          : Promise.resolve(homeData("New household task")),
      subscribe: () => () => undefined,
    };
    const connected = coordinator({ home });
    const first = connected.refresh(context);
    const second = connected.refresh({
      ...context,
      householdId: "household-b",
      userId: "sam",
      viewerId: "sam",
    });
    const current = await second;
    resolveFirst?.(homeData("Stale task"));
    const stale = await first;

    expect(current.status).toBe("ready");
    expect(stale).toEqual({ status: "stale", generation: 1 });
    if (current.status === "ready") {
      expect(
        current.snapshot.today.some((item) => item.title === "Stale task"),
      ).toBe(false);
    }
  });

  it("uses owner versus permissioned Health scope and always redacts details", async () => {
    const owner = await coordinator().refresh(context);
    const shared = await coordinator({
      health: { load: async () => healthData("alex") },
    }).refresh({ ...context, userId: "sam", viewerId: "sam" });
    for (const result of [owner, shared]) {
      expect(result.status).toBe("ready");
      if (result.status !== "ready") continue;
      const health = result.snapshot.today.find(
        (item) => item.source === "health",
      );
      expect(health?.title).toBe("Health appointment");
      expect(JSON.stringify(health)).not.toContain("cardiology");
    }
    if (owner.status === "ready" && shared.status === "ready") {
      expect(
        owner.snapshot.today.find((item) => item.source === "health")?.ownership
          .scope,
      ).toBe("personal");
      expect(
        shared.snapshot.today.find((item) => item.source === "health")
          ?.ownership.scope,
      ).toBe("permissioned");
    }
  });

  it("filters Travel participants and preserves trip-local timed conversion", async () => {
    const included = await coordinator().refresh(context);
    const excluded = await coordinator({
      travel: { list: async () => [trip(["sam"])] },
    }).refresh(context);
    if (included.status === "ready") {
      const travel = included.snapshot.today.find(
        (item) => item.source === "travel",
      );
      expect(travel?.timing).toEqual({
        kind: "date-time",
        startsAt: "2026-09-27T07:15:00.000Z",
        timezone: "Europe/Lisbon",
      });
    }
    if (excluded.status === "ready") {
      expect(
        excluded.sources.find((source) => source.source === "travel")?.items,
      ).toEqual([]);
    }
  });

  it("guards composed subscriptions after a context switch", async () => {
    let homeRefresh: (() => void) | undefined;
    let calls = 0;
    const connected = coordinator({
      home: {
        load: async () => homeData(),
        subscribe: (_household, refresh) => {
          homeRefresh = refresh;
          return () => undefined;
        },
      },
    });
    await connected.refresh(context);
    const stop = connected.subscribe(context, () => calls++);
    homeRefresh?.();
    expect(calls).toBe(1);
    await connected.refresh({ ...context, householdId: "household-b" });
    homeRefresh?.();
    expect(calls).toBe(1);
    stop();
  });
});
