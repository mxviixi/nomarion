import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectedAgendaState } from "../lib/connectedAgendaReact";
import type { LifePlanningService, LifeRoutine } from "../lib/lifePlanning";
import { ConnectedPlanningManager } from "./ConnectedPlanningManager";

const agenda: ConnectedAgendaState = {
  status: "ready",
  context: null,
  refresh: vi.fn(),
  result: {
    status: "ready",
    generation: 1,
    contextToken: "alpha",
    snapshot: {
      overdue: [],
      today: [],
      comingUp: [],
      incompleteSources: [],
      disabledSources: [],
      missingSources: [],
      coverageComplete: true,
      allCaughtUpForToday: true,
    },
    sources: [
      {
        source: "inbox",
        state: "loaded",
        items: [
          {
            id: "inbox:item-a",
            source: "inbox",
            sourceId: "item-a",
            sourceVersion: 1,
            title: "Call the school",
            contextLabel: "Inbox",
            path: "/",
            timing: { kind: "all-day", date: "2026-10-03" },
            status: "open",
            ownership: {
              scope: "personal",
              ownerId: "person",
              label: "Private",
              privacy: "private",
            },
            estimatedMinutes: null,
          },
        ],
      },
    ],
  },
};

function service(overrides: Partial<LifePlanningService> = {}) {
  return {
    listRoutines: vi.fn().mockResolvedValue([]),
    listReminders: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => () => undefined),
    saveRoutine: vi.fn(),
    ensureRoutineRun: vi.fn(),
    scheduleReminder: vi.fn(),
    clearReminder: vi.fn(),
    ...overrides,
  } as unknown as LifePlanningService;
}

const context = {
  householdId: "alpha",
  userId: "person",
  viewerId: "person",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConnectedPlanningManager", () => {
  it("labels reminders as in-app only and schedules against the current timezone", async () => {
    const scheduleReminder = vi
      .fn()
      .mockImplementation(async (_context, _request, input) => ({
        ...input,
        householdId: "alpha",
        ownerId: "person",
        state: "scheduled",
        createdAt: "2026-10-03T00:00:00Z",
        updatedAt: "2026-10-03T00:00:00Z",
      }));
    const planning = service({ scheduleReminder });
    render(
      <ConnectedPlanningManager
        context={context}
        agenda={agenda}
        service={planning}
      />,
    );
    expect(
      await screen.findByText(/Push notifications are not enabled/),
    ).toBeVisible();

    fireEvent.click(screen.getByText("Add an in-app reminder"));
    fireEvent.change(screen.getByLabelText("Item"), {
      target: { value: "inbox:item-a" },
    });
    fireEvent.change(screen.getByLabelText("Reminder time"), {
      target: { value: "2026-10-04T09:30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set reminder" }));

    await screen.findByText("In-app reminder scheduled.");
    expect(scheduleReminder).toHaveBeenCalledOnce();
    expect(scheduleReminder.mock.calls[0][2]).toMatchObject({
      version: 0,
      source: "inbox",
      sourceId: "item-a",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
  });

  it("reuses the routine mutation identity after a failed save", async () => {
    const saved: LifeRoutine = {
      id: "routine-a",
      householdId: "alpha",
      ownerId: "person",
      visibility: "personal",
      title: "Morning reset",
      timezone: "UTC",
      estimatedMinutes: null,
      recurrence: { kind: "daily" },
      steps: [{ id: "step-a", title: "Open curtains" }],
      version: 1,
      archivedAt: null,
      createdAt: "2026-10-03T00:00:00Z",
      updatedAt: "2026-10-03T00:00:00Z",
    };
    const saveRoutine = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(saved);
    const planning = service({
      saveRoutine,
      ensureRoutineRun: vi.fn().mockResolvedValue({}),
    });
    render(
      <ConnectedPlanningManager
        context={context}
        agenda={agenda}
        service={planning}
      />,
    );
    await screen.findByText(/Push notifications/);
    fireEvent.click(screen.getByText("Add a routine"));
    fireEvent.change(screen.getByLabelText("Routine name"), {
      target: { value: "Morning reset" },
    });
    fireEvent.change(screen.getByLabelText("Steps, one per line"), {
      target: { value: "Open curtains" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add routine" }));
    await screen.findByText("Offline");
    fireEvent.click(screen.getByRole("button", { name: "Add routine" }));
    await screen.findByText("Routine added to Today.");

    expect(saveRoutine).toHaveBeenCalledTimes(2);
    expect(saveRoutine.mock.calls[0][1]).toBe(saveRoutine.mock.calls[1][1]);
    expect(saveRoutine.mock.calls[0][2].id).toBe(
      saveRoutine.mock.calls[1][2].id,
    );
  });

  it("clears old household rows before loading a new scope", async () => {
    const alpha: LifeRoutine = {
      id: "routine-alpha",
      householdId: "alpha",
      ownerId: "person",
      visibility: "personal",
      title: "Alpha routine",
      timezone: "UTC",
      estimatedMinutes: null,
      recurrence: { kind: "daily" },
      steps: [{ id: "step", title: "Alpha" }],
      version: 1,
      archivedAt: null,
      createdAt: "2026-10-03T00:00:00Z",
      updatedAt: "2026-10-03T00:00:00Z",
    };
    let resolveBeta!: (value: LifeRoutine[]) => void;
    const listRoutines = vi.fn(({ householdId }) =>
      householdId === "alpha"
        ? Promise.resolve([alpha])
        : new Promise<LifeRoutine[]>((resolve) => {
            resolveBeta = resolve;
          }),
    );
    const planning = service({ listRoutines });
    const view = render(
      <ConnectedPlanningManager
        context={context}
        agenda={agenda}
        service={planning}
      />,
    );
    expect(await screen.findByText("Alpha routine")).toBeVisible();
    view.rerender(
      <ConnectedPlanningManager
        context={{ ...context, householdId: "beta" }}
        agenda={agenda}
        service={planning}
      />,
    );
    expect(screen.queryByText("Alpha routine")).not.toBeInTheDocument();
    resolveBeta([]);
    await waitFor(() =>
      expect(
        screen.queryByText("Loading routines and reminders…"),
      ).not.toBeInTheDocument(),
    );
  });
});
