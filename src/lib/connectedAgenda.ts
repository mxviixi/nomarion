import {
  ALL_AGENDA_SOURCES,
  buildAgendaSnapshot,
  fitnessAgendaItems,
  healthAgendaItems,
  homeAgendaItems,
  inboxAgendaSource,
  routineAgendaSource,
  travelAgendaItems,
  type AgendaAdapterInput,
  type AgendaSnapshot,
  type AgendaSource,
  type AgendaSourceResult,
  type InboxAgendaRecord,
  type RoutineAgendaRecord,
} from "./agenda";
import type { FitnessService } from "./fitness";
import type { HealthService } from "./healthTypes";
import type { HomeService } from "./homeTypes";
import type { TravelService } from "./travel";

export type ConnectedAgendaContext = {
  householdId: string;
  householdLabel: string;
  userId: string;
  viewerId: string;
  healthProfileId?: string | null;
  timezone: string;
};

export type ConnectedAgendaFeatureFlags = Partial<
  Record<AgendaSource, boolean>
>;

export type ConnectedAgendaReader<T> = {
  read(
    context: Readonly<ConnectedAgendaContext>,
  ): Promise<AgendaAdapterInput<T>>;
  subscribe?(
    context: Readonly<ConnectedAgendaContext>,
    refresh: () => void,
  ): () => void;
};

export type ConnectedAgendaServices = {
  home?: Pick<HomeService, "load" | "subscribe">;
  fitness?: Pick<FitnessService, "load">;
  health?: Pick<HealthService, "load">;
  travel?: Pick<TravelService, "list">;
  inbox?: ConnectedAgendaReader<InboxAgendaRecord>;
  routine?: ConnectedAgendaReader<RoutineAgendaRecord>;
};

export type ConnectedAgendaResult = {
  status: "ready";
  generation: number;
  contextToken: string;
  sources: AgendaSourceResult[];
  snapshot: AgendaSnapshot;
};

export type StaleConnectedAgendaResult = {
  status: "stale";
  generation: number;
};

export type ConnectedAgendaLoadResult =
  ConnectedAgendaResult | StaleConnectedAgendaResult;

export type ConnectedAgendaCoordinator = {
  refresh(context: ConnectedAgendaContext): Promise<ConnectedAgendaLoadResult>;
  subscribe(context: ConnectedAgendaContext, refresh: () => void): () => void;
  invalidate(): void;
};

export class ConnectedAgendaUnavailableError extends Error {}
export class ConnectedAgendaAccessLossError extends Error {}

function contextToken(context: ConnectedAgendaContext): string {
  return JSON.stringify([
    context.householdId,
    context.userId,
    context.viewerId,
    context.healthProfileId ?? null,
    context.timezone,
  ]);
}

function dateInTimezone(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function disabled(source: AgendaSource): AgendaSourceResult {
  return {
    source,
    state: "disabled",
    items: [],
    message: `${source} is disabled for this build.`,
  };
}

function unavailable(source: AgendaSource): AgendaSourceResult {
  return {
    source,
    state: "unavailable",
    items: [],
    message: `${source} is not connected.`,
  };
}

function failed(source: AgendaSource, error: unknown): AgendaSourceResult {
  if (error instanceof ConnectedAgendaAccessLossError) {
    return {
      source,
      state: "access-loss",
      items: [],
      message: `${source} access is unavailable.`,
    };
  }
  if (error instanceof ConnectedAgendaUnavailableError)
    return unavailable(source);
  return {
    source,
    state: "error",
    items: [],
    message: `${source} could not be loaded.`,
  };
}

export function createConnectedAgendaCoordinator(options: {
  services: ConnectedAgendaServices;
  flags?: ConnectedAgendaFeatureFlags;
  clock: () => Date;
}): ConnectedAgendaCoordinator {
  let generation = 0;
  let activeContext = "";
  const enabled = (source: AgendaSource) => options.flags?.[source] !== false;

  const load = async (
    source: AgendaSource,
    context: ConnectedAgendaContext,
  ): Promise<AgendaSourceResult> => {
    if (!enabled(source)) return disabled(source);
    try {
      if (source === "home") {
        if (!options.services.home) return unavailable(source);
        const data = await options.services.home.load(context.householdId);
        return {
          source,
          state: "loaded",
          items: homeAgendaItems(data, {
            householdLabel: context.householdLabel,
          }),
        };
      }
      if (source === "fitness") {
        if (!options.services.fitness) return unavailable(source);
        const entries = await options.services.fitness.load(
          context.householdId,
        );
        return {
          source,
          state: "loaded",
          items: fitnessAgendaItems(entries, { ownerId: context.userId }),
        };
      }
      if (source === "health") {
        if (!options.services.health) return unavailable(source);
        const data = await options.services.health.load(
          context.householdId,
          context.healthProfileId ?? null,
        );
        return {
          source,
          state: "loaded",
          items: healthAgendaItems(data.appointments, data.profiles, {
            viewerId: context.viewerId,
          }),
        };
      }
      if (source === "travel") {
        if (!options.services.travel) return unavailable(source);
        const trips = await options.services.travel.list(context.householdId);
        return {
          source,
          state: "loaded",
          items: travelAgendaItems(trips, {
            userId: context.userId,
            householdLabel: context.householdLabel,
          }),
        };
      }
      if (source === "inbox") {
        if (!options.services.inbox) return unavailable(source);
        return inboxAgendaSource(await options.services.inbox.read(context), {
          householdLabel: context.householdLabel,
        });
      }
      if (!options.services.routine) return unavailable(source);
      return routineAgendaSource(await options.services.routine.read(context), {
        householdLabel: context.householdLabel,
      });
    } catch (error) {
      return failed(source, error);
    }
  };

  return {
    async refresh(context) {
      const requestGeneration = ++generation;
      const token = contextToken(context);
      activeContext = token;
      const now = options.clock();
      // Every source settles independently so one rejected service never erases
      // other authorized records.
      const sources = await Promise.all(
        ALL_AGENDA_SOURCES.map((source) => load(source, context)),
      );
      if (requestGeneration !== generation || activeContext !== token) {
        return { status: "stale", generation: requestGeneration };
      }
      return {
        status: "ready",
        generation: requestGeneration,
        contextToken: token,
        sources,
        snapshot: buildAgendaSnapshot(
          sources,
          {
            today: dateInTimezone(now, context.timezone),
            timezone: context.timezone,
          },
          ALL_AGENDA_SOURCES,
        ),
      };
    },
    subscribe(context, refresh) {
      const token = contextToken(context);
      const guardedRefresh = () => {
        if (activeContext === token) refresh();
      };
      const stops = [
        options.services.home?.subscribe(context.householdId, guardedRefresh),
        options.services.inbox?.subscribe?.(context, guardedRefresh),
        options.services.routine?.subscribe?.(context, guardedRefresh),
      ].filter((stop): stop is () => void => Boolean(stop));
      return () => stops.forEach((stop) => stop());
    },
    invalidate() {
      generation += 1;
      activeContext = "";
    },
  };
}
