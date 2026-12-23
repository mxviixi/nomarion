import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgendaSource, PrioritizedAgendaItem } from "../lib/agenda";
import type { ConnectedAgendaState } from "../lib/connectedAgendaReact";
import { ConnectedTodayView } from "./ConnectedTodayView";

const labels: Record<AgendaSource, string> = {
  home: "Home task",
  fitness: "Fitness plan",
  health: "Private diagnosis text",
  travel: "Board train",
  inbox: "Call landlord",
  routine: "Morning reset",
};

function item(source: AgendaSource, index: number): PrioritizedAgendaItem {
  return {
    id: `${source}:${index}`,
    source,
    sourceId: String(index),
    sourceVersion: 1,
    title: labels[source],
    contextLabel: source,
    path: source === "inbox" ? "/add" : `/apps/${source}`,
    timing: { kind: "all-day", date: "2026-09-27" },
    status: "open",
    ownership: {
      scope: source === "home" ? "household" : "personal",
      ownerId: "person",
      label: source === "home" ? "Cedar" : "Only you",
      privacy: source === "home" ? "household" : "private",
    },
    estimatedMinutes: 10,
    sensitivity: source === "health" ? "health" : "standard",
    capabilities:
      source === "inbox" || source === "routine" ? ["complete"] : [],
    agendaDate: "2026-09-27",
    priority: "today",
    priorityReason: "Due 2026-09-27",
  };
}

function state(
  overrides: Partial<ConnectedAgendaState> = {},
): ConnectedAgendaState {
  const sources = (
    ["home", "fitness", "health", "travel", "inbox", "routine"] as const
  ).map((source, index) => ({
    source,
    state: "loaded" as const,
    items: [item(source, index)],
  }));
  return {
    status: "ready",
    context: {
      householdId: "house",
      householdLabel: "Cedar",
      userId: "person",
      viewerId: "person",
      timezone: "America/Chicago",
    },
    refresh: vi.fn(),
    result: {
      status: "ready",
      generation: 1,
      contextToken: "one",
      sources,
      snapshot: {
        overdue: [],
        today: sources.flatMap((source) => source.items),
        comingUp: [],
        incompleteSources: [],
        disabledSources: [],
        missingSources: [],
        coverageComplete: true,
        allCaughtUpForToday: false,
      },
    },
    ...overrides,
  };
}

afterEach(cleanup);

describe("ConnectedTodayView", () => {
  it("renders all six sources with a bounded Next/Later plan and redacts Health", () => {
    render(
      <MemoryRouter>
        <ConnectedTodayView agenda={state()} />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "One thing to start" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Later" })).toBeVisible();
    expect(screen.getByText("Home task")).toBeVisible();
    expect(screen.getByText("Fitness plan")).toBeVisible();
    expect(screen.getByText("Health appointment")).toBeVisible();
    expect(
      screen.queryByText("Private diagnosis text"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Board train")).toBeVisible();
    expect(screen.getByText("Call landlord")).toBeVisible();
    expect(screen.getByText("Morning reset")).toBeVisible();
    expect(screen.getByText(/3 items · 90 min/)).toBeVisible();
  });

  it("reports partial coverage and never announces caught up", () => {
    const agenda = state();
    agenda.result = {
      ...agenda.result!,
      sources: [
        {
          source: "home",
          state: "error",
          items: [],
          message: "Home could not be loaded.",
        },
        ...agenda.result!.sources.filter((source) => source.source !== "home"),
      ],
      snapshot: {
        ...agenda.result!.snapshot,
        overdue: [],
        today: [],
        coverageComplete: false,
        allCaughtUpForToday: false,
        incompleteSources: [
          {
            source: "home",
            state: "error",
            items: [],
            message: "Home could not be loaded.",
          },
        ],
      },
    };
    render(
      <MemoryRouter>
        <ConnectedTodayView agenda={agenda} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Your update is partial.")).toBeVisible();
    expect(screen.getByText(/No next item is available yet/)).toBeVisible();
    expect(screen.queryByText(/caught up/i)).not.toBeInTheDocument();
  });

  it("offers inline completion only when a connected action is supported", () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <ConnectedTodayView
          agenda={state()}
          action={{
            canComplete: (candidate) =>
              candidate.source === "inbox" || candidate.source === "routine",
            complete,
            pendingItemId: null,
            error: "",
          }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.queryByRole("button", { name: "Complete Home task" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Complete Call landlord" }),
    );
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({ source: "inbox", sourceId: "4" }),
    );
  });

  it("announces mutation failures and prevents duplicate submission in flight", () => {
    render(
      <MemoryRouter>
        <ConnectedTodayView
          agenda={state()}
          action={{
            canComplete: (candidate) => candidate.source === "inbox",
            complete: vi.fn().mockResolvedValue(undefined),
            pendingItemId: "inbox:4",
            error: "Completion was not confirmed.",
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Completion was not confirmed.",
    );
    expect(
      screen.getByRole("button", { name: "Complete Call landlord" }),
    ).toBeDisabled();
  });

  it("applies saved capacity and submits an explicit replacement", () => {
    const saveCapacity = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <ConnectedTodayView
          agenda={state()}
          planning={{
            capacity: { maxItems: 1, maxMinutes: 30 },
            preferences: {},
            savingCapacity: false,
            recovering: false,
            notice: "",
            saveCapacity,
            recoverOverdue: vi.fn().mockResolvedValue(undefined),
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/1 items · 30 min/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Items"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveCapacity).toHaveBeenCalledWith({ maxItems: 2, maxMinutes: 45 });
  });

  it("offers supported resumable recovery actions without delegation", () => {
    const agenda = state();
    const overdue = agenda
      .result!.snapshot.today.slice(0, 2)
      .map((candidate) => ({
        ...candidate,
        priority: "overdue" as const,
        priorityReason: "Overdue",
      }));
    agenda.result = {
      ...agenda.result!,
      snapshot: {
        ...agenda.result!.snapshot,
        overdue,
        today: agenda.result!.snapshot.today.slice(2),
      },
    };
    const recoverOverdue = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <ConnectedTodayView
          agenda={agenda}
          planning={{
            capacity: { maxItems: 3, maxMinutes: 90 },
            preferences: {},
            savingCapacity: false,
            recovering: false,
            notice: "",
            saveCapacity: vi.fn().mockResolvedValue(undefined),
            recoverOverdue,
          }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep today" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Waiting" }));
    fireEvent.click(screen.getByRole("button", { name: "No longer needed" }));
    expect(recoverOverdue).toHaveBeenNthCalledWith(1, "keep-today");
    expect(recoverOverdue).toHaveBeenNthCalledWith(2, "waiting");
    expect(recoverOverdue).toHaveBeenNthCalledWith(3, "discard");
    expect(
      screen.queryByRole("button", { name: /delegate/i }),
    ).not.toBeInTheDocument();
  });

  it("renders a truthful empty state when every source loaded", () => {
    const agenda = state();
    agenda.result = {
      ...agenda.result!,
      sources: agenda.result!.sources.map((source) => ({
        ...source,
        items: [],
      })),
      snapshot: {
        ...agenda.result!.snapshot,
        overdue: [],
        today: [],
        comingUp: [],
        coverageComplete: true,
        allCaughtUpForToday: true,
      },
    };
    render(
      <MemoryRouter>
        <ConnectedTodayView agenda={agenda} />
      </MemoryRouter>,
    );
    expect(screen.getByText("You’re caught up for today.")).toBeVisible();
    expect(
      screen.getByText(/No open or overdue items were found/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Capture something" }),
    ).toHaveAttribute("href", "/add");
    expect(screen.queryByText(/partial/i)).not.toBeInTheDocument();
  });
});
