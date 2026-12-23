import { describe, expect, it } from "vitest";
import {
  AGENDA_ACTION_CAPABILITIES,
  createAgendaActionDispatcher,
  createHomeActionHandler,
  createLocalInboxActionHandler,
  createLocalRoutineActionHandler,
  createMixedRecoveryPlan,
  resumeMixedRecoveryPlan,
  type AgendaActionCommand,
  type AgendaActionTarget,
} from "./agendaActions";

function target(
  source: AgendaActionTarget["source"],
  sourceId: string,
  overrides: Partial<AgendaActionTarget> = {},
): AgendaActionTarget {
  return {
    source,
    sourceId,
    sourceVersion: 1,
    accessible: true,
    state: "open",
    capabilities: [...AGENDA_ACTION_CAPABILITIES[source]],
    ...overrides,
  };
}

function command(
  overrides: Partial<AgendaActionCommand> = {},
): AgendaActionCommand {
  return {
    requestId: "request-1",
    action: "complete",
    source: "inbox",
    sourceId: "item-1",
    sourceVersion: 1,
    ...overrides,
  };
}

describe("agenda action dispatcher", () => {
  it("publishes only explicitly supported source capabilities", () => {
    expect(AGENDA_ACTION_CAPABILITIES).toEqual({
      home: ["complete", "reschedule"],
      fitness: [],
      health: [],
      travel: [],
      inbox: ["complete", "defer", "reschedule", "delegate", "discard"],
      routine: ["complete", "defer"],
    });
  });

  it("confirms local Inbox actions once and exactly replays the receipt", async () => {
    let calls = 0;
    const operation = async () => {
      calls += 1;
      return { sourceVersion: 2 };
    };
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async () => target("inbox", "item-1"),
      handlers: [
        createLocalInboxActionHandler({
          complete: operation,
          defer: operation,
          reschedule: operation,
          delegate: operation,
          discard: operation,
        }),
      ],
    });

    const first = await dispatcher.execute(command());
    const replay = await dispatcher.execute(command());
    expect(first).toEqual(
      expect.objectContaining({ state: "confirmed", sourceVersion: 2 }),
    );
    expect(replay).toEqual(first);
    expect(calls).toBe(1);
    await expect(
      dispatcher.execute(command({ action: "discard" })),
    ).rejects.toThrow(/reused with different content/);
  });

  it("rechecks access, version and open state before every mutation", async () => {
    let current = target("home", "occurrence");
    let calls = 0;
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async () => current,
      handlers: [
        createHomeActionHandler({
          complete: async () => {
            calls += 1;
            return { sourceVersion: 2 };
          },
          reschedule: async () => ({ sourceVersion: 2 }),
        }),
      ],
    });

    current = { ...current, accessible: false };
    expect(
      await dispatcher.execute(
        command({
          requestId: "access",
          source: "home",
          sourceId: "occurrence",
        }),
      ),
    ).toEqual(expect.objectContaining({ state: "failed" }));
    current = { ...current, accessible: true, sourceVersion: 2 };
    expect(
      await dispatcher.execute(
        command({
          requestId: "version",
          source: "home",
          sourceId: "occurrence",
        }),
      ),
    ).toEqual(expect.objectContaining({ state: "failed" }));
    current = { ...current, sourceVersion: 1, state: "complete" };
    expect(
      await dispatcher.execute(
        command({
          requestId: "closed",
          source: "home",
          sourceId: "occurrence",
        }),
      ),
    ).toEqual(expect.objectContaining({ state: "unsupported" }));
    expect(calls).toBe(0);
  });

  it("retries an unconfirmed operation with the same request identity", async () => {
    let calls = 0;
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async () => target("routine", "run"),
      handlers: [
        createLocalRoutineActionHandler({
          complete: async () => {
            calls += 1;
            if (calls === 1) throw new Error("lost response");
            return { sourceVersion: 2 };
          },
          defer: async () => ({ sourceVersion: 2 }),
        }),
      ],
    });
    const input = command({
      requestId: "routine-retry",
      source: "routine",
      sourceId: "run",
    });
    expect(await dispatcher.execute(input)).toEqual(
      expect.objectContaining({ state: "failed" }),
    );
    expect(await dispatcher.execute(input)).toEqual(
      expect.objectContaining({ state: "confirmed" }),
    );
    expect(calls).toBe(2);
  });

  it("does not invent Fitness, Health or Travel mutations", async () => {
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async (input) => target(input.source, input.sourceId),
      handlers: [],
    });
    for (const source of ["fitness", "health", "travel"] as const) {
      expect(
        await dispatcher.execute(
          command({ requestId: source, source, sourceId: `${source}-1` }),
        ),
      ).toEqual(expect.objectContaining({ state: "unsupported" }));
    }
  });
});

describe("mixed-source recovery plan", () => {
  it("retains confirmed steps and retries only failed steps", async () => {
    const attempts: Record<string, number> = {};
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async (input) => target(input.source, input.sourceId),
      handlers: [
        createHomeActionHandler({
          complete: async ({ command: input }) => {
            attempts[input.sourceId] = (attempts[input.sourceId] ?? 0) + 1;
            if (input.sourceId === "filter" && attempts[input.sourceId] === 1)
              throw new Error("temporary");
            return { sourceVersion: 2 };
          },
          reschedule: async () => ({ sourceVersion: 2 }),
        }),
        createLocalInboxActionHandler({
          complete: async () => ({ sourceVersion: 2 }),
          defer: async () => ({ sourceVersion: 2 }),
          reschedule: async () => ({ sourceVersion: 2 }),
          delegate: async () => ({ sourceVersion: 2 }),
          discard: async () => ({ sourceVersion: 2 }),
        }),
      ],
    });
    const initial = createMixedRecoveryPlan("reset-week", [
      {
        action: "complete",
        source: "home",
        sourceId: "dishes",
        sourceVersion: 1,
      },
      {
        action: "complete",
        source: "home",
        sourceId: "filter",
        sourceVersion: 1,
      },
      {
        action: "discard",
        source: "inbox",
        sourceId: "old-note",
        sourceVersion: 1,
      },
    ]);

    const first = await resumeMixedRecoveryPlan(initial, dispatcher);
    expect(first.state).toBe("needs-retry");
    expect(first.steps.map((step) => step.state)).toEqual([
      "confirmed",
      "failed",
      "confirmed",
    ]);
    const resumed = await resumeMixedRecoveryPlan(first, dispatcher);
    expect(resumed.state).toBe("complete");
    expect(resumed.steps.map((step) => step.attempts)).toEqual([1, 2, 1]);
    expect(attempts).toEqual({ dishes: 1, filter: 2 });
    expect(resumed.steps.map((step) => step.command.requestId)).toEqual([
      "reset-week:step:1",
      "reset-week:step:2",
      "reset-week:step:3",
    ]);
  });

  it("keeps unsupported steps terminal when a plan resumes", async () => {
    const dispatcher = createAgendaActionDispatcher({
      resolveTarget: async (input) => target(input.source, input.sourceId),
      handlers: [],
    });
    const plan = createMixedRecoveryPlan("unsupported", [
      {
        action: "complete",
        source: "health",
        sourceId: "visit",
        sourceVersion: 1,
      },
    ]);
    const first = await resumeMixedRecoveryPlan(plan, dispatcher);
    const resumed = await resumeMixedRecoveryPlan(first, dispatcher);
    expect(resumed.state).toBe("complete");
    expect(resumed.steps[0]).toEqual(
      expect.objectContaining({ state: "unsupported", attempts: 1 }),
    );
  });
});
