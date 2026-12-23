import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ConnectedAgendaContext,
  ConnectedAgendaCoordinator,
  ConnectedAgendaLoadResult,
} from "./connectedAgenda";
import {
  ConnectedAgendaProvider,
  useConnectedAgenda,
} from "./connectedAgendaReact";

const auth = vi.hoisted(() => ({
  user: { id: "person" } as { id: string } | null,
}));
const household = vi.hoisted(() => ({
  current: { id: "alpha", name: "Alpha" } as {
    id: string;
    name: string;
  } | null,
}));
const clearContext = vi.hoisted(() => vi.fn());

vi.mock("./auth", () => ({ useAuth: () => auth }));
vi.mock("./households", () => ({
  useHouseholds: () => ({ ...household, membership: null }),
}));
vi.mock("./lifePlanning", () => ({
  lifePlanningService: {
    inboxReader: { read: vi.fn() },
    routineReader: { read: vi.fn() },
    clearContext,
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function result(context: ConnectedAgendaContext): ConnectedAgendaLoadResult {
  return {
    status: "ready",
    generation: 1,
    contextToken: context.householdId,
    sources: [],
    snapshot: {
      overdue: [],
      today: [],
      comingUp: [],
      incompleteSources: [],
      disabledSources: [],
      missingSources: [],
      coverageComplete: false,
      allCaughtUpForToday: false,
    },
  };
}

function Probe() {
  const agenda = useConnectedAgenda();
  return (
    <div>
      <span>{agenda.status}</span>
      <span>{agenda.result?.contextToken ?? "cleared"}</span>
    </div>
  );
}

function Navigation() {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div>
      <span data-testid="path">{location.pathname}</span>
      <button onClick={() => navigate("/life")}>Life</button>
      <button onClick={() => navigate("/add")}>Add</button>
      <button onClick={() => navigate("/")}>Today</button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  auth.user = { id: "person" };
  household.current = { id: "alpha", name: "Alpha" };
  vi.clearAllMocks();
});

describe("ConnectedAgendaProvider", () => {
  it("clears immediately and ignores a prior household result", async () => {
    const alpha = deferred<ConnectedAgendaLoadResult>();
    const beta = deferred<ConnectedAgendaLoadResult>();
    const coordinator: ConnectedAgendaCoordinator = {
      invalidate: vi.fn(),
      subscribe: vi.fn(() => () => undefined),
      refresh: vi.fn((context) =>
        context.householdId === "alpha" ? alpha.promise : beta.promise,
      ),
    };
    const view = render(
      <MemoryRouter>
        <ConnectedAgendaProvider
          coordinator={coordinator}
          resolveContext={async (context) => context}
        >
          <Probe />
        </ConnectedAgendaProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("loading")).toBeVisible();

    household.current = { id: "beta", name: "Beta" };
    view.rerender(
      <MemoryRouter>
        <ConnectedAgendaProvider
          coordinator={coordinator}
          resolveContext={async (context) => context}
        >
          <Probe />
        </ConnectedAgendaProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("cleared")).toBeVisible();
    await act(async () =>
      alpha.resolve(
        result({
          householdId: "alpha",
          householdLabel: "Alpha",
          userId: "person",
          viewerId: "person",
          timezone: "UTC",
        }),
      ),
    );
    expect(screen.queryByText("alpha")).not.toBeInTheDocument();

    await act(async () =>
      beta.resolve(
        result({
          householdId: "beta",
          householdLabel: "Beta",
          userId: "person",
          viewerId: "person",
          timezone: "UTC",
        }),
      ),
    );
    expect(screen.getByText("beta")).toBeVisible();
    expect(clearContext).toHaveBeenCalled();
  });

  it("keeps a same-scope snapshot visible while browser refresh events coalesce", async () => {
    const revalidation = deferred<ConnectedAgendaLoadResult>();
    const coordinator: ConnectedAgendaCoordinator = {
      invalidate: vi.fn(),
      subscribe: vi.fn(() => () => undefined),
      refresh: vi
        .fn()
        .mockImplementationOnce(async (context) => result(context))
        .mockImplementationOnce(() => revalidation.promise),
    };
    render(
      <MemoryRouter>
        <ConnectedAgendaProvider
          coordinator={coordinator}
          resolveContext={async (context) => context}
        >
          <Probe />
        </ConnectedAgendaProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("alpha")).toBeVisible();

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });

    expect(coordinator.refresh).toHaveBeenCalledTimes(2);
    expect(screen.getByText("ready")).toBeVisible();
    expect(screen.getByText("alpha")).toBeVisible();

    await act(async () =>
      revalidation.resolve(
        result({
          householdId: "alpha",
          householdLabel: "Alpha",
          userId: "person",
          viewerId: "person",
          timezone: "UTC",
        }),
      ),
    );
  });

  it("refreshes on entering Today but not on arbitrary route changes", async () => {
    const coordinator: ConnectedAgendaCoordinator = {
      invalidate: vi.fn(),
      subscribe: vi.fn(() => () => undefined),
      refresh: vi.fn(async (context) => result(context)),
    };
    render(
      <MemoryRouter>
        <ConnectedAgendaProvider
          coordinator={coordinator}
          resolveContext={async (context) => context}
        >
          <Navigation />
          <Probe />
        </ConnectedAgendaProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("alpha")).toBeVisible();
    expect(coordinator.refresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Life" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/life");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/add");
    expect(coordinator.refresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/");
    await act(async () => Promise.resolve());
    expect(coordinator.refresh).toHaveBeenCalledTimes(2);
  });
});
