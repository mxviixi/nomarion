import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, TodayFirstUse, TodayPanel } from "./Dashboard";

vi.mock("../lib/home", () => ({
  homeService: {
    load: vi.fn(async () => ({
      items: [{}],
      plans: [],
      events: [],
    })),
    subscribe: vi.fn(() => () => undefined),
  },
}));
vi.mock("../lib/notes", () => ({
  notesService: {
    list: vi.fn(async () => []),
    subscribe: vi.fn(() => () => undefined),
  },
}));
vi.mock("../lib/fitness", () => ({
  fitnessService: { load: vi.fn(async () => []) },
}));

vi.mock("../lib/connectedAgendaReact", () => ({
  useConnectedAgenda: () => ({
    status: "ready",
    context: {
      householdId: "house",
      householdLabel: "Maple",
      userId: "alex",
      viewerId: "alex",
      timezone: "America/Chicago",
    },
    refresh: vi.fn(),
    result: {
      status: "ready",
      generation: 1,
      contextToken: "maple",
      sources: [
        {
          source: "home",
          state: "loaded",
          items: [
            {
              id: "home:one",
              source: "home",
              sourceId: "one",
              sourceVersion: 1,
              title: "Replace furnace filter",
              contextLabel: "Home",
              path: "/apps/home/maintenance/one",
              timing: { kind: "all-day", date: "2026-09-27" },
              status: "open",
              ownership: {
                scope: "household",
                ownerId: null,
                label: "Maple",
                privacy: "household",
              },
              estimatedMinutes: 15,
            },
          ],
        },
        ...(["fitness", "health", "travel", "inbox", "routine"] as const).map(
          (source) => ({ source, state: "loaded", items: [] }),
        ),
      ],
      snapshot: {
        overdue: [],
        today: [
          {
            id: "home:one",
            source: "home",
            sourceId: "one",
            sourceVersion: 1,
            title: "Replace furnace filter",
            contextLabel: "Home",
            path: "/apps/home/maintenance/one",
            timing: { kind: "all-day", date: "2026-09-27" },
            status: "open",
            ownership: {
              scope: "household",
              ownerId: null,
              label: "Maple",
              privacy: "household",
            },
            estimatedMinutes: 15,
            agendaDate: "2026-09-27",
            priority: "today",
            priorityReason: "Due 2026-09-27",
          },
        ],
        comingUp: [],
        incompleteSources: [],
        disabledSources: [],
        missingSources: [],
        coverageComplete: true,
        allCaughtUpForToday: false,
      },
    },
  }),
}));

vi.mock("../lib/households", () => ({
  useHouseholds: () => ({
    current: { id: "house", name: "Maple" },
    members: [{ user_id: "alex" }, { user_id: "sam" }],
  }),
}));

afterEach(cleanup);

describe("Today workspace", () => {
  it("renders the shared source-backed agenda instead of module prompts", async () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "Your life today" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: /Replace furnace filter/ }),
    ).toHaveAttribute("href", "/apps/home/maintenance/one");
    expect(screen.queryByText(/upcoming home work/i)).not.toBeInTheDocument();
  });

  it("keeps the Life-page rail compact", () => {
    render(
      <MemoryRouter>
        <TodayPanel />
      </MemoryRouter>,
    );
    expect(
      screen.getAllByRole("link", { name: /Review|Open plan/i }),
    ).toHaveLength(3);
    expect(screen.queryByText(/confirmed due items/i)).not.toBeInTheDocument();
  });

  it("offers one focused starting point with production routes", () => {
    render(
      <MemoryRouter>
        <TodayFirstUse />
      </MemoryRouter>,
    );
    const firstUse = screen.getByRole("region", {
      name: "Start with one thing",
    });
    expect(
      within(firstUse).getByRole("link", { name: /Add a task/ }),
    ).toHaveAttribute("href", "/apps/home/schedule?add=task");
    expect(
      within(firstUse).getByRole("link", { name: /Make a note/ }),
    ).toHaveAttribute("href", "/notes/new");
    expect(
      within(firstUse).getByRole("link", { name: /Plan a workout/ }),
    ).toHaveAttribute("href", "/apps/fitness");
    expect(within(firstUse).getByText("WHAT WILL SHOW UP HERE")).toBeVisible();
  });
});
