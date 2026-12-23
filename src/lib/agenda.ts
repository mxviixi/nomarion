import type { FitnessEntry } from "./fitness";
import type { HealthAppointment, HealthProfile } from "./healthTypes";
import type { HomeData } from "./homeTypes";
import type { Trip } from "./travel";

export type AgendaSource =
  "home" | "fitness" | "health" | "travel" | "inbox" | "routine";

export const AGENDA_SOURCES: readonly AgendaSource[] = [
  "home",
  "fitness",
  "health",
  "travel",
];

export const ALL_AGENDA_SOURCES: readonly AgendaSource[] = [
  ...AGENDA_SOURCES,
  "inbox",
  "routine",
];

export type AgendaOwnership = {
  scope: "personal" | "permissioned" | "household";
  ownerId: string | null;
  label: string;
  privacy: "private" | "household" | "explicitly-shared";
};

export type AgendaCapability =
  "complete" | "defer" | "reschedule" | "delegate" | "discard";

export type AgendaSensitivity = "standard" | "health" | "financial";

export type AgendaTiming =
  | { kind: "all-day"; date: string }
  | { kind: "date-time"; startsAt: string; timezone: string };

export type AgendaItem = {
  id: string;
  source: AgendaSource;
  sourceId: string;
  sourceVersion?: number | null;
  title: string;
  contextLabel: string;
  path: string;
  timing: AgendaTiming;
  status: "open" | "completed" | "cancelled" | "skipped";
  ownership: AgendaOwnership;
  assigneeId?: string | null;
  estimatedMinutes: number | null;
  capabilities?: AgendaCapability[];
  sensitivity?: AgendaSensitivity;
};

export type SourceBackedAgendaItem = AgendaItem & {
  sourceVersion: number | null;
  assigneeId: string | null;
  capabilities: AgendaCapability[];
  sensitivity: AgendaSensitivity;
};

export type AgendaSourceResult = {
  source: AgendaSource;
  state:
    | "loaded"
    | "loading"
    | "failed"
    | "error"
    | "unavailable"
    | "access-loss"
    | "disabled";
  items: AgendaItem[];
  message?: string;
};

export type AgendaPriority = "overdue" | "today" | "coming-up";

export type PrioritizedAgendaItem = AgendaItem & {
  agendaDate: string;
  priority: AgendaPriority;
  priorityReason: string;
};

export type AgendaSnapshot = {
  overdue: PrioritizedAgendaItem[];
  today: PrioritizedAgendaItem[];
  comingUp: PrioritizedAgendaItem[];
  incompleteSources: AgendaSourceResult[];
  disabledSources: AgendaSourceResult[];
  missingSources: AgendaSource[];
  coverageComplete: boolean;
  allCaughtUpForToday: boolean;
};

export type AgendaContext = {
  today: string;
  timezone: string;
};

const sourceOrder: Record<AgendaSource, number> = {
  home: 0,
  fitness: 1,
  health: 2,
  travel: 3,
  inbox: 4,
  routine: 5,
};

export function validAgendaDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateInTimezone(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const read = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function agendaDate(
  item: Pick<AgendaItem, "timing">,
  displayTimezone: string,
): string {
  if (item.timing.kind === "all-day") return item.timing.date;
  return dateInTimezone(new Date(item.timing.startsAt), displayTimezone);
}

function scheduledTime(item: AgendaItem, displayTimezone: string): string {
  if (item.timing.kind === "all-day") return "99:99";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: displayTimezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(item.timing.startsAt));
  const read = (type: "hour" | "minute") =>
    parts.find((part) => part.type === type)?.value ?? "99";
  return `${read("hour")}:${read("minute")}`;
}

function compareAgendaItems(
  left: PrioritizedAgendaItem,
  right: PrioritizedAgendaItem,
  timezone: string,
): number {
  return (
    left.agendaDate.localeCompare(right.agendaDate) ||
    scheduledTime(left, timezone).localeCompare(
      scheduledTime(right, timezone),
    ) ||
    sourceOrder[left.source] - sourceOrder[right.source] ||
    left.title.localeCompare(right.title) ||
    left.id.localeCompare(right.id)
  );
}

export function prioritizeAgendaItems(
  items: AgendaItem[],
  context: AgendaContext,
): PrioritizedAgendaItem[] {
  if (!validAgendaDate(context.today)) {
    throw new Error("Agenda today must be a valid YYYY-MM-DD date.");
  }
  // Validate the zone up front so a source failure cannot be mistaken for an
  // empty agenda by a caller.
  dateInTimezone(new Date(0), context.timezone);

  return items
    .filter((item) => item.status === "open")
    .map((item): PrioritizedAgendaItem | null => {
      if (
        (item.timing.kind === "all-day" &&
          !validAgendaDate(item.timing.date)) ||
        (item.timing.kind === "date-time" &&
          Number.isNaN(Date.parse(item.timing.startsAt)))
      ) {
        return null;
      }
      const date = agendaDate(item, context.timezone);
      const priority: AgendaPriority =
        date < context.today
          ? "overdue"
          : date === context.today
            ? "today"
            : "coming-up";
      return {
        ...item,
        agendaDate: date,
        priority,
        priorityReason:
          priority === "overdue"
            ? `Due before ${context.today}`
            : priority === "today"
              ? `Due ${context.today}`
              : `Scheduled after ${context.today}`,
      };
    })
    .filter((item): item is PrioritizedAgendaItem => item !== null)
    .sort((left, right) => compareAgendaItems(left, right, context.timezone));
}

export function buildAgendaSnapshot(
  sources: AgendaSourceResult[],
  context: AgendaContext,
  expectedSources: readonly AgendaSource[] = AGENDA_SOURCES,
): AgendaSnapshot {
  const expected = [...new Set(expectedSources)];
  const sourceById = new Map(sources.map((source) => [source.source, source]));
  const missingSources = expected.filter((source) => !sourceById.has(source));
  const expectedResults = expected.flatMap((source) => {
    const result = sourceById.get(source);
    return result ? [result] : [];
  });
  const incompleteSources = expectedResults.filter(
    (source) => source.state !== "loaded" && source.state !== "disabled",
  );
  const disabledSources = expectedResults.filter(
    (source) => source.state === "disabled",
  );
  const prioritized = prioritizeAgendaItems(
    expectedResults.flatMap((source) =>
      source.state === "loaded" ? source.items : [],
    ),
    context,
  );
  const overdue = prioritized.filter((item) => item.priority === "overdue");
  const today = prioritized.filter((item) => item.priority === "today");
  const coverageComplete =
    expected.length > 0 &&
    missingSources.length === 0 &&
    incompleteSources.length === 0;

  return {
    overdue,
    today,
    comingUp: prioritized.filter((item) => item.priority === "coming-up"),
    incompleteSources,
    disabledSources,
    missingSources,
    coverageComplete,
    allCaughtUpForToday:
      coverageComplete && overdue.length === 0 && today.length === 0,
  };
}

export function homeAgendaItems(
  data: HomeData,
  options: { householdLabel: string },
): AgendaItem[] {
  const plans = new Map(data.plans.map((plan) => [plan.id, plan]));
  return data.occurrences.flatMap((occurrence): AgendaItem[] => {
    const plan = plans.get(occurrence.plan_id);
    if (
      !plan ||
      !occurrence.due_date ||
      !validAgendaDate(occurrence.due_date) ||
      plan.paused ||
      plan.archived_at
    ) {
      return [];
    }
    return [
      {
        id: `home:${occurrence.id}`,
        source: "home",
        sourceId: occurrence.id,
        sourceVersion: occurrence.version,
        title: plan.title,
        contextLabel: "Home",
        path: `/apps/home/maintenance/${plan.id}`,
        timing: { kind: "all-day", date: occurrence.due_date },
        status: occurrence.status,
        ownership: {
          scope: "household",
          ownerId: plan.assignee,
          label: options.householdLabel,
          privacy: "household",
        },
        assigneeId: plan.assignee,
        estimatedMinutes: null,
        capabilities: ["complete", "reschedule"],
        sensitivity: "standard",
      },
    ];
  });
}

export function fitnessAgendaItems(
  entries: FitnessEntry[],
  options: { ownerId: string; ownerLabel?: string },
): AgendaItem[] {
  const loggedPlans = new Set(
    entries.flatMap((entry) =>
      entry.kind === "workout" && entry.source_plan ? [entry.source_plan] : [],
    ),
  );
  return entries.flatMap((entry): AgendaItem[] => {
    if (entry.kind !== "plan" || !validAgendaDate(entry.date)) return [];
    return [
      {
        id: `fitness:${entry.id}`,
        source: "fitness",
        sourceId: entry.id,
        sourceVersion: entry.version,
        title: entry.title || "Planned workout",
        contextLabel: "Fitness",
        path: "/apps/fitness",
        timing: { kind: "all-day", date: entry.date },
        status: loggedPlans.has(entry.id) ? "completed" : "open",
        ownership: {
          scope: "personal",
          ownerId: options.ownerId,
          label: options.ownerLabel ?? "Only you",
          privacy: "private",
        },
        assigneeId: options.ownerId,
        estimatedMinutes: entry.minutes > 0 ? entry.minutes : null,
        capabilities: ["complete"],
        sensitivity: "standard",
      },
    ];
  });
}

export function healthAgendaItems(
  appointments: HealthAppointment[],
  profiles: HealthProfile[],
  options: { viewerId: string },
): AgendaItem[] {
  const profileOwners = new Map(
    profiles.map((profile) => [profile.id, profile.owner_id]),
  );
  return appointments.flatMap((appointment): AgendaItem[] => {
    if (
      !profileOwners.has(appointment.profile_id) ||
      Number.isNaN(Date.parse(appointment.starts_at))
    ) {
      return [];
    }
    const ownerId = profileOwners.get(appointment.profile_id) ?? null;
    const sharedByPermission = ownerId !== options.viewerId;
    const status: AgendaItem["status"] =
      appointment.status === "upcoming"
        ? "open"
        : appointment.status === "completed"
          ? "completed"
          : "cancelled";
    return [
      {
        id: `health:${appointment.id}`,
        source: "health",
        sourceId: appointment.id,
        sourceVersion: appointment.version,
        title: "Health appointment",
        contextLabel: "Health",
        path: "/apps/health",
        timing: {
          kind: "date-time",
          startsAt: appointment.starts_at,
          timezone: appointment.timezone,
        },
        status,
        ownership: {
          scope: sharedByPermission ? "permissioned" : "personal",
          ownerId,
          label: sharedByPermission
            ? "Shared with you by permission"
            : "Only you",
          privacy: sharedByPermission ? "explicitly-shared" : "private",
        },
        assigneeId: ownerId,
        estimatedMinutes: null,
        capabilities: [],
        sensitivity: "health",
      },
    ];
  });
}

export function travelAgendaItems(
  trips: Trip[],
  options: { userId: string; householdLabel: string },
): AgendaItem[] {
  return trips.flatMap((trip) => {
    if (trip.archived || !trip.participant_ids.includes(options.userId)) {
      return [];
    }
    return trip.itinerary.flatMap((item): AgendaItem[] => {
      if (!validAgendaDate(item.date)) return [];
      const startsAt = item.time
        ? zonedDateTimeToIso(item.date, item.time, trip.timezone)
        : null;
      if (item.time && !startsAt) return [];
      const shared = trip.shared;
      return [
        {
          id: `travel:${trip.id}:${item.id}`,
          source: "travel",
          sourceId: `${trip.id}:${item.id}`,
          sourceVersion: trip.version,
          title: item.title,
          contextLabel: `Travel · ${trip.title}`,
          path: "/apps/travel",
          timing: startsAt
            ? { kind: "date-time", startsAt, timezone: trip.timezone }
            : { kind: "all-day", date: item.date },
          status: "open",
          ownership: {
            scope: shared ? "household" : "personal",
            ownerId: trip.owner_id,
            label: shared ? options.householdLabel : "Only you",
            privacy: shared ? "explicitly-shared" : "private",
          },
          assigneeId: trip.owner_id,
          estimatedMinutes: null,
          capabilities: [],
          sensitivity: "standard",
        },
      ];
    });
  });
}

export type AgendaAdapterInput<T> =
  | { state: "ready"; records: T[] }
  | { state: "error"; message: string }
  | { state: "unavailable"; message: string }
  | { state: "access-loss" };

export type InboxAgendaRecord = {
  id: string;
  version: number;
  title: string;
  date: string | null;
  time: string | null;
  timezone: string;
  visibility: "personal" | "household";
  ownerId: string;
  assigneeId: string | null;
  estimatedMinutes: number | null;
  state: "open" | "waiting" | "complete" | "discarded";
};

export type RoutineAgendaRecord = {
  id: string;
  version: number;
  routineId: string;
  title: string;
  date: string;
  timezone: string;
  visibility: "personal" | "household";
  ownerId: string;
  estimatedMinutes: number | null;
  state: "open" | "deferred" | "complete";
};

function sourceFailure(
  source: "inbox" | "routine",
  input: Exclude<AgendaAdapterInput<unknown>, { state: "ready" }>,
): AgendaSourceResult {
  return {
    source,
    state: input.state,
    items: [],
    message:
      input.state === "access-loss"
        ? `${source === "inbox" ? "Inbox" : "Routines"} access is unavailable.`
        : input.message,
  };
}

export function inboxAgendaSource(
  input: AgendaAdapterInput<InboxAgendaRecord>,
  options: { householdLabel: string },
): AgendaSourceResult {
  if (input.state !== "ready") return sourceFailure("inbox", input);
  const items = input.records.flatMap((record): AgendaItem[] => {
    if (!record.date || !validAgendaDate(record.date)) return [];
    const startsAt = record.time
      ? zonedDateTimeToIso(record.date, record.time, record.timezone)
      : null;
    if (record.time && !startsAt) return [];
    const household = record.visibility === "household";
    return [
      {
        id: `inbox:${record.id}`,
        source: "inbox",
        sourceId: record.id,
        sourceVersion: record.version,
        title: record.title,
        contextLabel: "Inbox",
        path: "/add",
        timing: startsAt
          ? { kind: "date-time", startsAt, timezone: record.timezone }
          : { kind: "all-day", date: record.date },
        status:
          record.state === "complete"
            ? "completed"
            : record.state === "discarded"
              ? "cancelled"
              : record.state === "waiting"
                ? "skipped"
                : "open",
        ownership: {
          scope: household ? "household" : "personal",
          ownerId: record.ownerId,
          label: household ? options.householdLabel : "Only you",
          privacy: household ? "household" : "private",
        },
        assigneeId: record.assigneeId,
        estimatedMinutes: record.estimatedMinutes,
        capabilities: household
          ? ["complete", "defer", "reschedule", "delegate", "discard"]
          : ["complete", "defer", "reschedule", "discard"],
        sensitivity: "standard",
      },
    ];
  });
  return { source: "inbox", state: "loaded", items };
}

export function routineAgendaSource(
  input: AgendaAdapterInput<RoutineAgendaRecord>,
  options: { householdLabel: string },
): AgendaSourceResult {
  if (input.state !== "ready") return sourceFailure("routine", input);
  const items = input.records.flatMap((record): AgendaItem[] => {
    if (!validAgendaDate(record.date) || record.state !== "open") return [];
    const household = record.visibility === "household";
    return [
      {
        id: `routine:${record.id}`,
        source: "routine",
        sourceId: record.id,
        sourceVersion: record.version,
        title: record.title,
        contextLabel: "Routine",
        path: "/",
        timing: { kind: "all-day", date: record.date },
        status: "open",
        ownership: {
          scope: household ? "household" : "personal",
          ownerId: record.ownerId,
          label: household ? options.householdLabel : "Only you",
          privacy: household ? "household" : "private",
        },
        assigneeId: record.ownerId,
        estimatedMinutes: record.estimatedMinutes,
        capabilities: ["complete", "defer"],
        sensitivity: "standard",
      },
    ];
  });
  return { source: "routine", state: "loaded", items };
}

function zonedDateTimeToIso(
  date: string,
  time: string,
  timezone: string,
): string | null {
  if (!validAgendaDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const requested = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = requested;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
  const readParts = (value: number) => {
    const parts = formatter.formatToParts(new Date(value));
    const read = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value ?? Number.NaN);
    return {
      year: read("year"),
      month: read("month"),
      day: read("day"),
      hour: read("hour"),
      minute: read("minute"),
    };
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const observed = readParts(candidate);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
    );
    const adjustment = requested - observedAsUtc;
    if (adjustment === 0) break;
    candidate += adjustment;
  }
  const resolved = readParts(candidate);
  if (
    resolved.year !== year ||
    resolved.month !== month ||
    resolved.day !== day ||
    resolved.hour !== hour ||
    resolved.minute !== minute
  ) {
    return null;
  }
  return new Date(candidate).toISOString();
}
