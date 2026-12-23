import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConnectedAdd,
  ConnectedLife,
  ConnectedToday,
  ConnectedYou,
} from "./ConnectedMobile";
import { ConnectedMobileFrame } from "./LocalDemo";

const home = vi.hoisted(() => ({ load: vi.fn(), subscribe: vi.fn() }));
vi.mock("../lib/home", () => ({ homeService: home }));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    user: { id: "person-real", email: "member@example.com" },
    signOut: vi.fn(),
  }),
}));
vi.mock("../lib/connectedAgendaReact", () => ({
  useConnectedAgenda: () => ({
    status: "ready",
    context: {
      householdId: "household-real",
      householdLabel: "Cedar",
      userId: "person-real",
      viewerId: "person-real",
      timezone: "America/Chicago",
    },
    refresh: vi.fn(),
    result: {
      status: "ready",
      generation: 1,
      contextToken: "cedar",
      sources: [
        {
          source: "home",
          state: "loaded",
          items: [
            {
              id: "home:occurrence-real",
              source: "home",
              sourceId: "occurrence-real",
              sourceVersion: 1,
              title: "Replace furnace filter",
              contextLabel: "Home",
              path: "/apps/home/maintenance/plan-real",
              timing: { kind: "all-day", date: "2020-01-01" },
              status: "open",
              ownership: {
                scope: "household",
                ownerId: null,
                label: "Cedar",
                privacy: "household",
              },
              estimatedMinutes: null,
            },
          ],
        },
        ...(["fitness", "health", "travel", "inbox", "routine"] as const).map(
          (source) => ({ source, state: "loaded", items: [] }),
        ),
      ],
      snapshot: {
        overdue: [
          {
            id: "home:occurrence-real",
            source: "home",
            sourceId: "occurrence-real",
            sourceVersion: 1,
            title: "Replace furnace filter",
            contextLabel: "Home",
            path: "/apps/home/maintenance/plan-real",
            timing: { kind: "all-day", date: "2020-01-01" },
            status: "open",
            ownership: {
              scope: "household",
              ownerId: null,
              label: "Cedar",
              privacy: "household",
            },
            estimatedMinutes: null,
            agendaDate: "2020-01-01",
            priority: "overdue",
            priorityReason: "Due before 2026-09-27",
          },
        ],
        today: [],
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
    current: { id: "household-real", name: "Cedar" },
    members: [{ user_id: "person-real" }],
    membership: {
      is_admin: true,
      profile: { display_name: "Morgan" },
    },
  }),
}));
vi.mock("../lib/noteNavigation", () => ({
  useNoteNavigation: () => ({
    register: () => () => {},
    run: (action: () => unknown) => action(),
  }),
}));
vi.mock("../components/ThemeToggle", () => ({
  ThemeToggle: () => <button>Theme</button>,
}));

function renderMobile(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ConnectedMobileFrame>
        <Routes>
          <Route path="/" element={<ConnectedToday />} />
          <Route path="/life" element={<ConnectedLife />} />
          <Route path="/add" element={<ConnectedAdd />} />
          <Route path="/you" element={<ConnectedYou />} />
        </Routes>
      </ConnectedMobileFrame>
    </MemoryRouter>,
  );
}

describe("connected mobile parity", () => {
  beforeEach(() => {
    home.load.mockResolvedValue({
      settings: null,
      items: [],
      plans: [
        {
          id: "plan-real",
          title: "Replace furnace filter",
        },
      ],
      occurrences: [
        {
          id: "occurrence-real",
          plan_id: "plan-real",
          due_date: "2020-01-01",
        },
      ],
      supplies: [],
      events: [],
      movements: [],
    });
    home.subscribe.mockReturnValue(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("uses the five current tabs and renders Today from the shared agenda", async () => {
    renderMobile("/");
    const navigation = screen.getByRole("navigation", {
      name: "Main navigation",
    });
    expect(within(navigation).getAllByRole("link")).toHaveLength(5);
    expect(navigation).toHaveTextContent("TodayLifeAddAsk LunaYou");
    expect(
      await screen.findByRole("link", { name: /Replace furnace filter/ }),
    ).toHaveAttribute("href", "/apps/home/maintenance/plan-real");
    expect(screen.queryByText("Strength workout")).not.toBeInTheDocument();
    expect(screen.queryByText("Maple household")).not.toBeInTheDocument();
  });

  it("uses durable capture destinations and labels unavailable spaces truthfully", async () => {
    const add = renderMobile("/add");
    expect(screen.getByRole("main")).toHaveClass("local-add");
    expect(screen.getByRole("radio", { name: /Personal Inbox/ })).toBeEnabled();
    expect(
      screen.getByRole("radio", { name: /Shared Home task/ }),
    ).toBeEnabled();
    expect(screen.getByRole("radio", { name: /Household note/ })).toBeEnabled();
    expect(screen.getByRole("radio", { name: /Health/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    add.unmount();
    renderMobile("/life");
    await waitFor(() =>
      expect(
        screen.getByText("Travel").closest(".local-life-space"),
      ).toHaveClass("is-muted"),
    );
    expect(screen.getAllByText("Coming soon").length).toBeGreaterThan(0);
    expect(
      screen
        .getAllByRole("link", { name: /Ask Luna/ })
        .every((link) => link.getAttribute("href") === "/ai"),
    ).toBe(true);
  });

  it("shows the authenticated identity and real account administration routes", () => {
    renderMobile("/you");
    expect(screen.getByText("Morgan")).toBeInTheDocument();
    expect(screen.getByText("Cedar")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Account & settings/ }),
    ).toHaveAttribute("href", "/account");
    expect(
      screen.getByRole("link", { name: /Manage household/ }),
    ).toHaveAttribute("href", "/household");
    expect(screen.queryByText(/fictional/i)).not.toBeInTheDocument();
  });
});
