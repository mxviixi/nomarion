import type {
  ConnectedAgendaContext,
  ConnectedAgendaReader,
} from "./connectedAgenda";
import { supabase } from "./supabase";
import type {
  AgendaAdapterInput,
  InboxAgendaRecord,
  RoutineAgendaRecord,
} from "./agenda";

export type LifeVisibility = "personal" | "household";
export type LifeSource = "home" | "fitness" | "travel" | "inbox" | "routine";
export type LifeInboxState = "open" | "waiting" | "complete" | "discarded";
export type LifeReminderState = "scheduled" | "due" | "cleared";
export type LifeRoutineRunState = "open" | "deferred" | "complete";
export type LifeRecoveryAction =
  "keep-today" | "reschedule" | "waiting" | "discard";

export type LifePlanningContext = Pick<
  ConnectedAgendaContext,
  "householdId" | "userId" | "viewerId"
>;

export type LifeInboxItem = {
  id: string;
  householdId: string;
  ownerId: string;
  visibility: LifeVisibility;
  title: string;
  details: string;
  date: string | null;
  time: string | null;
  timezone: string;
  estimatedMinutes: number | null;
  assigneeId: string | null;
  state: LifeInboxState;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LifeItemPreference = {
  id: string;
  householdId: string;
  ownerId: string;
  source: LifeSource;
  sourceId: string;
  pinnedDate: string | null;
  estimatedMinutes: number | null;
  deferUntil: string | null;
  waiting: boolean;
  discarded: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LifeDailyCapacity = {
  householdId: string;
  ownerId: string;
  maxItems: number | null;
  maxMinutes: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LifeAssignee = { id: string; name: string };

export type LifeReminder = {
  id: string;
  householdId: string;
  ownerId: string;
  source: LifeSource;
  sourceId: string;
  dueAt: string;
  timezone: string;
  state: LifeReminderState;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LifeRoutineStep = { id: string; title: string };
export type LifeRoutineRecurrence =
  { kind: "daily" } | { kind: "weekdays" } | { kind: "weekly"; days: number[] };

export type LifeRoutine = {
  id: string;
  householdId: string;
  ownerId: string;
  visibility: LifeVisibility;
  title: string;
  timezone: string;
  estimatedMinutes: number | null;
  recurrence: LifeRoutineRecurrence;
  steps: LifeRoutineStep[];
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LifeRoutineRunStep = LifeRoutineStep & {
  completed: boolean;
  completedAt: string | null;
};

export type LifeRoutineRun = {
  id: string;
  routineId: string;
  householdId: string;
  ownerId: string;
  localDate: string;
  timezone: string;
  steps: LifeRoutineRunStep[];
  state: LifeRoutineRunState;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LifeRequestReceipt = {
  householdId: string;
  ownerId: string;
  requestId: string;
  operation: string;
  request: unknown;
  result: unknown;
  createdAt: string;
};

export type SaveInboxInput = {
  id: string;
  version: number;
  title: string;
  details: string;
  visibility: LifeVisibility;
  visibilityConfirmed: boolean;
  date: string | null;
  time: string | null;
  timezone: string;
  estimatedMinutes: number | null;
  assigneeId: string | null;
};

export type SavePreferenceInput = {
  id: string;
  version: number;
  source: LifeSource;
  sourceId: string;
  pinnedDate: string | null;
  estimatedMinutes: number | null;
  deferUntil: string | null;
  waiting: boolean;
  discarded: boolean;
};

export type RecoveryInput = {
  action: LifeRecoveryAction;
  today: string;
  rescheduleDate?: string;
  items: Array<{
    source: LifeSource;
    sourceId: string;
    preferenceVersion: number;
  }>;
};

export type ScheduleReminderInput = {
  id: string;
  version: number;
  source: LifeSource;
  sourceId: string;
  dueAt: string;
  timezone: string;
};

export type SaveRoutineInput = {
  id: string;
  version: number;
  title: string;
  visibility: LifeVisibility;
  visibilityConfirmed: boolean;
  timezone: string;
  estimatedMinutes: number | null;
  recurrence: LifeRoutineRecurrence;
  steps: LifeRoutineStep[];
  archived: boolean;
};

export type LifePlanningService = {
  listInbox(context: LifePlanningContext): Promise<LifeInboxItem[]>;
  listAssignees(context: LifePlanningContext): Promise<LifeAssignee[]>;
  listPreferences(context: LifePlanningContext): Promise<LifeItemPreference[]>;
  getDailyCapacity(
    context: LifePlanningContext,
  ): Promise<LifeDailyCapacity | null>;
  listReminders(context: LifePlanningContext): Promise<LifeReminder[]>;
  listRoutines(context: LifePlanningContext): Promise<LifeRoutine[]>;
  listRoutineRuns(context: LifePlanningContext): Promise<LifeRoutineRun[]>;
  listReceipts(context: LifePlanningContext): Promise<LifeRequestReceipt[]>;
  inboxReader: ConnectedAgendaReader<InboxAgendaRecord>;
  routineReader: ConnectedAgendaReader<RoutineAgendaRecord>;
  saveInbox(
    context: LifePlanningContext,
    requestId: string,
    input: SaveInboxInput,
  ): Promise<LifeInboxItem>;
  setInboxState(
    context: LifePlanningContext,
    requestId: string,
    input: { id: string; version: number; state: LifeInboxState },
  ): Promise<LifeInboxItem>;
  savePreference(
    context: LifePlanningContext,
    requestId: string,
    input: SavePreferenceInput,
  ): Promise<LifeItemPreference>;
  saveDailyCapacity(
    context: LifePlanningContext,
    requestId: string,
    input: {
      version: number;
      maxItems: number | null;
      maxMinutes: number | null;
    },
  ): Promise<LifeDailyCapacity>;
  recover(
    context: LifePlanningContext,
    requestId: string,
    input: RecoveryInput,
  ): Promise<{ action: LifeRecoveryAction; affected: number }>;
  scheduleReminder(
    context: LifePlanningContext,
    requestId: string,
    input: ScheduleReminderInput,
  ): Promise<LifeReminder>;
  snoozeReminder(
    context: LifePlanningContext,
    requestId: string,
    input: { id: string; version: number; dueAt: string; timezone: string },
  ): Promise<LifeReminder>;
  clearReminder(
    context: LifePlanningContext,
    requestId: string,
    input: { id: string; version: number },
  ): Promise<LifeReminder>;
  saveRoutine(
    context: LifePlanningContext,
    requestId: string,
    input: SaveRoutineInput,
  ): Promise<LifeRoutine>;
  ensureRoutineRun(
    context: LifePlanningContext,
    requestId: string,
    input: {
      id: string;
      routineId: string;
      routineVersion: number;
      localDate: string;
    },
  ): Promise<LifeRoutineRun>;
  setRoutineStep(
    context: LifePlanningContext,
    requestId: string,
    input: {
      id: string;
      version: number;
      stepId: string;
      completed: boolean;
    },
  ): Promise<LifeRoutineRun>;
  setRoutineRunState(
    context: LifePlanningContext,
    requestId: string,
    input: { id: string; version: number; state: LifeRoutineRunState },
  ): Promise<LifeRoutineRun>;
  subscribe(context: LifePlanningContext, changed: () => void): () => void;
  clearContext(): void;
};

export class LifePlanningError extends Error {}
export class LifePlanningConflictError extends LifePlanningError {}
export class LifePlanningAccessError extends LifePlanningError {}
export class LifePlanningRequestConflictError extends LifePlanningError {}
export class LifePlanningUnavailableError extends LifePlanningError {}
export class LifePlanningContextChangedError extends LifePlanningError {}
export class LifePlanningValidationError extends LifePlanningError {}

export type LifePlanningClient = Pick<
  NonNullable<typeof supabase>,
  "from" | "rpc" | "channel" | "removeChannel"
>;

type DbInbox = {
  id: string;
  household_id: string;
  owner_id: string;
  visibility: LifeVisibility;
  title: string;
  details: string;
  scheduled_date: string | null;
  scheduled_time: string | null;
  timezone: string;
  estimated_minutes: number | null;
  assignee_id: string | null;
  state: LifeInboxState;
  version: number;
  created_at: string;
  updated_at: string;
};

type DbPreference = {
  id: string;
  household_id: string;
  owner_id: string;
  source: LifeSource;
  source_id: string;
  pinned_date: string | null;
  estimated_minutes: number | null;
  defer_until: string | null;
  waiting: boolean;
  discarded: boolean;
  version: number;
  created_at: string;
  updated_at: string;
};

type DbReminder = {
  id: string;
  household_id: string;
  owner_id: string;
  source: LifeSource;
  source_id: string;
  due_at: string;
  timezone: string;
  state: LifeReminderState;
  version: number;
  created_at: string;
  updated_at: string;
};

type DbRoutine = {
  id: string;
  household_id: string;
  owner_id: string;
  visibility: LifeVisibility;
  title: string;
  timezone: string;
  estimated_minutes: number | null;
  recurrence: LifeRoutineRecurrence;
  steps: LifeRoutineStep[];
  version: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

type DbRun = {
  id: string;
  routine_id: string;
  household_id: string;
  owner_id: string;
  local_date: string;
  timezone: string;
  steps: Array<
    LifeRoutineStep & { completed: boolean; completed_at: string | null }
  >;
  state: LifeRoutineRunState;
  version: number;
  created_at: string;
  updated_at: string;
};

type DbReceipt = {
  household_id: string;
  owner_id: string;
  request_id: string;
  operation: string;
  request: unknown;
  result: unknown;
  created_at: string;
};

type DbCapacity = {
  household_id: string;
  owner_id: string;
  max_items: number | null;
  max_minutes: number | null;
  version: number;
  created_at: string;
  updated_at: string;
};

const fields = {
  inbox:
    "id,household_id,owner_id,visibility,title,details,scheduled_date,scheduled_time,timezone,estimated_minutes,assignee_id,state,version,created_at,updated_at",
  preference:
    "id,household_id,owner_id,source,source_id,pinned_date,estimated_minutes,defer_until,waiting,discarded,version,created_at,updated_at",
  capacity:
    "household_id,owner_id,max_items,max_minutes,version,created_at,updated_at",
  reminder:
    "id,household_id,owner_id,source,source_id,due_at,timezone,state,version,created_at,updated_at",
  routine:
    "id,household_id,owner_id,visibility,title,timezone,estimated_minutes,recurrence,steps,version,archived_at,created_at,updated_at",
  run: "id,routine_id,household_id,owner_id,local_date,timezone,steps,state,version,created_at,updated_at",
  receipt:
    "household_id,owner_id,request_id,operation,request,result,created_at",
} as const;

function contextToken(context: LifePlanningContext): string {
  if (!context.householdId || !context.userId || !context.viewerId) {
    throw new LifePlanningValidationError(
      "A current account and household are required.",
    );
  }
  return JSON.stringify([
    context.householdId,
    context.userId,
    context.viewerId,
  ]);
}

function safeError(error: unknown): LifePlanningError {
  if (error instanceof LifePlanningError) return error;
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "";
  if (/REQUEST_REUSED/i.test(message))
    return new LifePlanningRequestConflictError(
      "This request identity belongs to a different action.",
    );
  if (/CONFLICT|ALREADY_COMPLETE/i.test(message))
    return new LifePlanningConflictError(
      "This item changed. Refresh it before retrying.",
    );
  if (
    /AUTHENTICATION|ACCESS|MEMBERSHIP|UNAVAILABLE|permission denied|SOURCE_UNAVAILABLE/i.test(
      message,
    )
  )
    return new LifePlanningAccessError(
      "Access ended or the referenced item is no longer available.",
    );
  if (/INVALID|DUPLICATE|NOT_SCHEDULED/i.test(message))
    return new LifePlanningValidationError(
      "Review this planning action and try again.",
    );
  return new LifePlanningError(
    "Life planning could not complete that request.",
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value: unknown): Record<string, unknown> {
  if (!isObject(value))
    throw new LifePlanningError("Life planning returned an invalid response.");
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new LifePlanningValidationError(`Invalid ${label}.`);
  return value;
}

function inbox(rowInput: unknown): LifeInboxItem {
  const row = requireObject(rowInput) as DbInbox;
  return {
    id: row.id,
    householdId: row.household_id,
    ownerId: row.owner_id,
    visibility: row.visibility,
    title: row.title,
    details: row.details,
    date: row.scheduled_date,
    time: row.scheduled_time ? row.scheduled_time.slice(0, 5) : null,
    timezone: row.timezone,
    estimatedMinutes: row.estimated_minutes,
    assigneeId: row.assignee_id,
    state: row.state,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function preference(rowInput: unknown): LifeItemPreference {
  const row = requireObject(rowInput) as DbPreference;
  return {
    id: row.id,
    householdId: row.household_id,
    ownerId: row.owner_id,
    source: row.source,
    sourceId: row.source_id,
    pinnedDate: row.pinned_date,
    estimatedMinutes: row.estimated_minutes,
    deferUntil: row.defer_until,
    waiting: row.waiting,
    discarded: row.discarded,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function capacity(rowInput: unknown): LifeDailyCapacity {
  const row = requireObject(rowInput) as DbCapacity;
  return {
    householdId: row.household_id,
    ownerId: row.owner_id,
    maxItems: row.max_items,
    maxMinutes: row.max_minutes,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function reminder(rowInput: unknown): LifeReminder {
  const row = requireObject(rowInput) as DbReminder;
  return {
    id: row.id,
    householdId: row.household_id,
    ownerId: row.owner_id,
    source: row.source,
    sourceId: row.source_id,
    dueAt: row.due_at,
    timezone: row.timezone,
    state: row.state,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function routine(rowInput: unknown): LifeRoutine {
  const row = requireObject(rowInput) as DbRoutine;
  return {
    id: row.id,
    householdId: row.household_id,
    ownerId: row.owner_id,
    visibility: row.visibility,
    title: row.title,
    timezone: row.timezone,
    estimatedMinutes: row.estimated_minutes,
    recurrence: row.recurrence,
    steps: row.steps,
    version: row.version,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function run(rowInput: unknown): LifeRoutineRun {
  const row = requireObject(rowInput) as DbRun;
  return {
    id: row.id,
    routineId: row.routine_id,
    householdId: row.household_id,
    ownerId: row.owner_id,
    localDate: row.local_date,
    timezone: row.timezone,
    steps: row.steps.map((step) => ({
      id: step.id,
      title: step.title,
      completed: step.completed,
      completedAt: step.completed_at,
    })),
    state: row.state,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function receipt(rowInput: unknown): LifeRequestReceipt {
  const row = requireObject(rowInput) as DbReceipt;
  return {
    householdId: row.household_id,
    ownerId: row.owner_id,
    requestId: row.request_id,
    operation: row.operation,
    request: row.request,
    result: row.result,
    createdAt: row.created_at,
  };
}

function inboxPayload(input: SaveInboxInput): Record<string, unknown> {
  return {
    id: input.id,
    version: input.version,
    title: input.title,
    details: input.details,
    visibility: input.visibility,
    visibility_confirmed: input.visibilityConfirmed,
    date: input.date,
    time: input.time,
    timezone: input.timezone,
    estimated_minutes: input.estimatedMinutes,
    assignee_id: input.assigneeId,
  };
}

function readerFailure<T>(
  label: "Inbox" | "Routines",
  error: unknown,
): AgendaAdapterInput<T> {
  if (error instanceof LifePlanningUnavailableError)
    return { state: "unavailable", message: `${label} is not connected.` };
  if (
    error instanceof LifePlanningAccessError ||
    error instanceof LifePlanningContextChangedError
  )
    return { state: "access-loss" };
  return { state: "error", message: `${label} could not be loaded.` };
}

export function createLifePlanningService(
  db: LifePlanningClient | null,
): LifePlanningService {
  let activeToken: string | null = null;
  const pending = new Set<AbortController>();
  const subscriptions = new Set<() => void>();

  const clearPending = () => {
    pending.forEach((controller) => controller.abort());
    pending.clear();
  };
  const clearSubscriptions = () => {
    [...subscriptions].forEach((stop) => stop());
    subscriptions.clear();
  };
  const activate = (context: LifePlanningContext) => {
    const token = contextToken(context);
    if (activeToken !== null && activeToken !== token) {
      clearPending();
      clearSubscriptions();
    }
    activeToken = token;
    return token;
  };

  const perform = async <T>(
    context: LifePlanningContext,
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    if (!db)
      throw new LifePlanningUnavailableError("Life planning is not connected.");
    const token = activate(context);
    const controller = new AbortController();
    pending.add(controller);
    try {
      const value = await operation(controller.signal);
      if (activeToken !== token)
        throw new LifePlanningContextChangedError(
          "The account or household changed.",
        );
      return value;
    } catch (error) {
      if (activeToken !== token || controller.signal.aborted)
        throw new LifePlanningContextChangedError(
          "The account or household changed.",
        );
      throw safeError(error);
    } finally {
      pending.delete(controller);
    }
  };

  const list = async <T>(
    context: LifePlanningContext,
    table: string,
    selected: string,
    order: string,
    decode: (row: unknown) => T,
  ): Promise<T[]> =>
    perform(context, async (signal) => {
      const result = await db!
        .from(table)
        .select(selected)
        .eq("household_id", context.householdId)
        .order(order)
        .abortSignal(signal);
      if (result.error) throw result.error;
      return (result.data ?? []).map(decode);
    });

  const mutate = async <T>(
    context: LifePlanningContext,
    requestId: string,
    operation: string,
    data: Record<string, unknown>,
    decode: (value: unknown) => T,
  ): Promise<T> => {
    if (!requestId)
      throw new LifePlanningValidationError(
        "A stable request identity is required.",
      );
    return perform(context, async (signal) => {
      const result = await db!
        .rpc("mutate_life", {
          p_household: context.householdId,
          p_request: requestId,
          p_operation: operation,
          p_data: data,
        })
        .abortSignal(signal);
      if (result.error) throw result.error;
      return decode(result.data);
    });
  };

  const subscribeTables = (
    context: LifePlanningContext,
    tables: string[],
    changed: () => void,
  ) => {
    if (!db) return () => undefined;
    const token = activate(context);
    let stopped = false;
    let channel = db.channel(
      `life:${context.householdId}:${crypto.randomUUID()}`,
    );
    const guarded = () => {
      if (!stopped && activeToken === token) changed();
    };
    tables.forEach((table) => {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `household_id=eq.${context.householdId}`,
        },
        guarded,
      );
    });
    channel.subscribe();
    const stop = () => {
      if (stopped) return;
      stopped = true;
      subscriptions.delete(stop);
      void db.removeChannel(channel);
    };
    subscriptions.add(stop);
    return stop;
  };

  const service = {} as LifePlanningService;

  service.listInbox = (context) =>
    list(context, "life_inbox_items", fields.inbox, "created_at", inbox);
  service.listAssignees = (context) =>
    perform(context, async (signal) => {
      const result = await db!
        .from("household_members")
        .select("user_id,profile:profiles(id,display_name)")
        .eq("household_id", context.householdId)
        .order("joined_at")
        .abortSignal(signal);
      if (result.error) throw result.error;
      return (result.data ?? []).map((value) => {
        const row = requireObject(value);
        const profile = requireObject(row.profile);
        return {
          id: requireString(row.user_id, "assignee id"),
          name:
            profile.display_name === null
              ? "Household member"
              : requireString(profile.display_name, "assignee name"),
        };
      });
    });
  service.listPreferences = (context) =>
    list(
      context,
      "life_item_preferences",
      fields.preference,
      "created_at",
      preference,
    );
  service.getDailyCapacity = async (context) => {
    const rows = await list(
      context,
      "life_daily_capacity",
      fields.capacity,
      "created_at",
      capacity,
    );
    return rows[0] ?? null;
  };
  service.listReminders = (context) =>
    list(context, "life_reminders", fields.reminder, "due_at", reminder);
  service.listRoutines = (context) =>
    list(context, "life_routines", fields.routine, "created_at", routine);
  service.listRoutineRuns = (context) =>
    list(context, "life_routine_runs", fields.run, "local_date", run);
  service.listReceipts = (context) =>
    list(
      context,
      "life_request_receipts",
      fields.receipt,
      "created_at",
      receipt,
    );

  service.inboxReader = {
    async read(context) {
      try {
        const records = (await service.listInbox(context)).map(
          (item): InboxAgendaRecord => ({
            id: item.id,
            version: item.version,
            title: item.title,
            date: item.date,
            time: item.time,
            timezone: item.timezone,
            visibility: item.visibility,
            ownerId: item.ownerId,
            assigneeId: item.assigneeId,
            estimatedMinutes: item.estimatedMinutes,
            state: item.state,
          }),
        );
        return { state: "ready", records };
      } catch (error) {
        return readerFailure("Inbox", error);
      }
    },
    subscribe(context, changed) {
      return subscribeTables(context, ["life_inbox_items"], changed);
    },
  };

  service.routineReader = {
    async read(context) {
      try {
        const [runs, routines] = await Promise.all([
          service.listRoutineRuns(context),
          service.listRoutines(context),
        ]);
        const routinesById = new Map(routines.map((item) => [item.id, item]));
        const records = runs.flatMap((item): RoutineAgendaRecord[] => {
          const template = routinesById.get(item.routineId);
          if (!template) return [];
          return [
            {
              id: item.id,
              version: item.version,
              routineId: item.routineId,
              title: template.title,
              date: item.localDate,
              timezone: item.timezone,
              visibility: template.visibility,
              ownerId: item.ownerId,
              estimatedMinutes: template.estimatedMinutes,
              state: item.state,
            },
          ];
        });
        return { state: "ready", records };
      } catch (error) {
        return readerFailure("Routines", error);
      }
    },
    subscribe(context, changed) {
      return subscribeTables(
        context,
        ["life_routines", "life_routine_runs"],
        changed,
      );
    },
  };

  service.saveInbox = (context, requestId, input) =>
    mutate(context, requestId, "inbox_save", inboxPayload(input), inbox);
  service.setInboxState = (context, requestId, input) =>
    mutate(context, requestId, "inbox_state", input, inbox);
  service.savePreference = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "preference_save",
      {
        id: input.id,
        version: input.version,
        source: input.source,
        source_id: input.sourceId,
        pinned_date: input.pinnedDate,
        estimated_minutes: input.estimatedMinutes,
        defer_until: input.deferUntil,
        waiting: input.waiting,
        discarded: input.discarded,
      },
      preference,
    );
  service.saveDailyCapacity = (context, requestId, input) => {
    if (!requestId)
      return Promise.reject(
        new LifePlanningValidationError(
          "A stable request identity is required.",
        ),
      );
    return perform(context, async (signal) => {
      const result = await db!
        .rpc("save_life_daily_capacity", {
          p_household: context.householdId,
          p_request: requestId,
          p_expected: input.version,
          p_max_items: input.maxItems,
          p_max_minutes: input.maxMinutes,
        })
        .abortSignal(signal);
      if (result.error) throw result.error;
      return capacity(result.data);
    });
  };
  service.recover = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "recovery",
      {
        action: input.action,
        today: input.today,
        ...(input.rescheduleDate
          ? { reschedule_date: input.rescheduleDate }
          : {}),
        items: input.items.map((item) => ({
          source: item.source,
          source_id: item.sourceId,
          version: item.preferenceVersion,
        })),
      },
      (value) => {
        const result = requireObject(value);
        return {
          action: result.action as LifeRecoveryAction,
          affected: result.affected as number,
        };
      },
    );
  service.scheduleReminder = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "reminder_schedule",
      {
        id: input.id,
        version: input.version,
        source: input.source,
        source_id: input.sourceId,
        due_at: input.dueAt,
        timezone: input.timezone,
      },
      reminder,
    );
  service.snoozeReminder = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "reminder_snooze",
      {
        id: input.id,
        version: input.version,
        due_at: input.dueAt,
        timezone: input.timezone,
      },
      reminder,
    );
  service.clearReminder = (context, requestId, input) =>
    mutate(context, requestId, "reminder_clear", input, reminder);
  service.saveRoutine = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "routine_save",
      {
        id: input.id,
        version: input.version,
        title: input.title,
        visibility: input.visibility,
        visibility_confirmed: input.visibilityConfirmed,
        timezone: input.timezone,
        estimated_minutes: input.estimatedMinutes,
        recurrence: input.recurrence,
        steps: input.steps,
        archived: input.archived,
      },
      routine,
    );
  service.ensureRoutineRun = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "routine_run_ensure",
      {
        id: input.id,
        routine_id: input.routineId,
        routine_version: input.routineVersion,
        local_date: input.localDate,
      },
      run,
    );
  service.setRoutineStep = (context, requestId, input) =>
    mutate(
      context,
      requestId,
      "routine_run_step",
      {
        id: input.id,
        version: input.version,
        step_id: input.stepId,
        completed: input.completed,
      },
      run,
    );
  service.setRoutineRunState = (context, requestId, input) =>
    mutate(context, requestId, "routine_run_state", input, run);
  service.subscribe = (context, changed) =>
    subscribeTables(
      context,
      [
        "life_inbox_items",
        "life_item_preferences",
        "life_daily_capacity",
        "life_reminders",
        "life_routines",
        "life_routine_runs",
        "life_request_receipts",
      ],
      changed,
    );
  service.clearContext = () => {
    clearPending();
    clearSubscriptions();
    activeToken = null;
  };

  return service;
}

export function newLifeRequestId(): string {
  return crypto.randomUUID();
}

export const lifePlanningService = createLifePlanningService(supabase);
