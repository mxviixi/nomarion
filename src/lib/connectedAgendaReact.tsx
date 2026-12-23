import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import {
  createConnectedAgendaCoordinator,
  type ConnectedAgendaContext,
  type ConnectedAgendaCoordinator,
  type ConnectedAgendaResult,
} from "./connectedAgenda";
import { fitnessService } from "./fitness";
import { healthService } from "./health";
import { homeService } from "./home";
import { useHouseholds } from "./households";
import { lifePlanningService } from "./lifePlanning";
import { travelService } from "./travel";

export type ConnectedAgendaState = {
  status: "idle" | "loading" | "ready";
  context: ConnectedAgendaContext | null;
  result: ConnectedAgendaResult | null;
  refresh: () => void;
};

type ContextResolver = (
  context: ConnectedAgendaContext,
) => Promise<ConnectedAgendaContext>;

const AgendaContext = createContext<ConnectedAgendaState | null>(null);

const connectedAgendaCoordinator = createConnectedAgendaCoordinator({
  services: {
    home: homeService,
    fitness: fitnessService,
    health: healthService,
    travel: travelService,
    inbox: lifePlanningService.inboxReader,
    routine: lifePlanningService.routineReader,
  },
  flags: {
    health: import.meta.env.VITE_HEALTH_ENABLED === "true",
    travel: import.meta.env.VITE_TRAVEL_ENABLED === "true",
  },
  clock: () => new Date(),
});

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

async function resolveProfileContext(
  context: ConnectedAgendaContext,
): Promise<ConnectedAgendaContext> {
  if (import.meta.env.VITE_HEALTH_ENABLED !== "true") return context;
  try {
    const index = await healthService.load(context.householdId, null);
    const profile = index.profiles.find(
      (candidate) => candidate.owner_id === context.userId,
    );
    if (!profile) return context;
    return {
      ...context,
      healthProfileId: profile.id,
      timezone: profile.timezone || context.timezone,
    };
  } catch {
    // The coordinator will report the Health source failure independently.
    return context;
  }
}

export function ConnectedAgendaProvider({
  children,
  coordinator = connectedAgendaCoordinator,
  resolveContext = resolveProfileContext,
}: {
  children: ReactNode;
  coordinator?: ConnectedAgendaCoordinator;
  resolveContext?: ContextResolver;
}) {
  const { user } = useAuth();
  const { current, membership } = useHouseholds();
  const location = useLocation();
  const [state, setState] = useState<Omit<ConnectedAgendaState, "refresh">>({
    status: "idle",
    context: null,
    result: null,
  });
  const generation = useRef(0);
  const stopSubscription = useRef<(() => void) | null>(null);
  const activeBaseToken = useRef("");
  const activeResolvedToken = useRef("");
  const lastPathname = useRef(location.pathname);
  const browserRefreshQueued = useRef(false);

  const baseContext = useMemo<ConnectedAgendaContext | null>(
    () =>
      user && current
        ? {
            householdId: current.id,
            householdLabel: current.name,
            userId: user.id,
            viewerId: user.id,
            healthProfileId: null,
            timezone: browserTimezone(),
          }
        : null,
    [current?.id, current?.name, user?.id],
  );

  const load = useCallback(() => {
    const request = ++generation.current;
    const nextBaseToken = baseContext
      ? JSON.stringify([
          baseContext.householdId,
          baseContext.userId,
          membership?.profile?.id ?? null,
          membership?.profile?.display_name ?? null,
        ])
      : "";
    const baseChanged = activeBaseToken.current !== nextBaseToken;
    activeBaseToken.current = nextBaseToken;
    stopSubscription.current?.();
    stopSubscription.current = null;
    coordinator.invalidate();
    if (baseChanged) lifePlanningService.clearContext();
    setState((previous) => {
      if (!baseContext) return { status: "idle", context: null, result: null };
      if (!baseChanged && previous.context && previous.result) return previous;
      return { status: "loading", context: null, result: null };
    });
    if (!baseContext) return;
    void resolveContext(baseContext)
      .then(async (resolved) => {
        if (request !== generation.current) return;
        const resolvedToken = JSON.stringify([
          resolved.householdId,
          resolved.userId,
          resolved.viewerId,
          resolved.healthProfileId ?? null,
          resolved.timezone,
        ]);
        const resolvedChanged =
          activeResolvedToken.current &&
          activeResolvedToken.current !== resolvedToken;
        if (resolvedChanged) {
          lifePlanningService.clearContext();
          setState({ status: "loading", context: null, result: null });
        }
        activeResolvedToken.current = resolvedToken;
        const loaded = await coordinator.refresh(resolved);
        if (request !== generation.current || loaded.status === "stale") return;
        setState({ status: "ready", context: resolved, result: loaded });
        stopSubscription.current = coordinator.subscribe(resolved, load);
      })
      .catch(() => {
        if (request !== generation.current) return;
        // Source-level failures normally settle inside the coordinator. A
        // resolver failure is kept as loading-safe, with no stale prior data.
        setState({ status: "idle", context: null, result: null });
      });
  }, [
    baseContext,
    coordinator,
    membership?.profile?.display_name,
    membership?.profile?.id,
    resolveContext,
  ]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const scheduleBrowserRefresh = () => {
      if (browserRefreshQueued.current) return;
      browserRefreshQueued.current = true;
      queueMicrotask(() => {
        browserRefreshQueued.current = false;
        load();
      });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") scheduleBrowserRefresh();
    };
    window.addEventListener("focus", scheduleBrowserRefresh);
    window.addEventListener("online", scheduleBrowserRefresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", scheduleBrowserRefresh);
      window.removeEventListener("online", scheduleBrowserRefresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  useEffect(
    () => () => {
      generation.current += 1;
      stopSubscription.current?.();
      stopSubscription.current = null;
      coordinator.invalidate();
      lifePlanningService.clearContext();
      activeBaseToken.current = "";
      activeResolvedToken.current = "";
    },
    [coordinator],
  );

  useEffect(() => {
    if (lastPathname.current === location.pathname) return;
    lastPathname.current = location.pathname;
    // Non-realtime sources catch up when the user returns to Today. Moving
    // between unrelated routes does not invalidate an otherwise fresh agenda.
    if (location.pathname === "/") load();
  }, [load, location.pathname]);

  const value = useMemo<ConnectedAgendaState>(
    () => ({ ...state, refresh: load }),
    [load, state],
  );
  return (
    <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>
  );
}

export function useConnectedAgenda(): ConnectedAgendaState {
  const value = useContext(AgendaContext);
  if (!value) {
    throw new Error("useConnectedAgenda requires ConnectedAgendaProvider.");
  }
  return value;
}
