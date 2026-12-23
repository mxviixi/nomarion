import {
  applyRecoveryCommand,
  applyReminderCommand,
  applyRoutineRunCommand,
  emptyRecoveryState,
  emptyReminderState,
  emptyRoutineState,
  ensureRoutineRun,
  refreshReminder,
  routineDate,
  type DailyCapacity,
  type InAppReminder,
  type ItemPreference,
  type PlanningSourceReference,
  type RecoveryCommand,
  type RecoveryReceipt,
  type RecoveryState,
  type ReminderCommand,
  type ReminderReceipt,
  type ReminderState,
  type RoutineRun,
  type RoutineRunCommand,
  type RoutineRunMutationReceipt,
  type RoutineState,
  type RoutineTemplate,
} from "./dailyPlanning";

export type CapacityCommand = {
  requestId: string;
  capacity: DailyCapacity;
};

export type CapacityReceipt = {
  requestId: string;
  fingerprint: string;
  capacity: DailyCapacity;
};

export type RoutineTemplateCommand = {
  requestId: string;
  template: RoutineTemplate;
};

export type RoutineTemplateReceipt = {
  requestId: string;
  fingerprint: string;
  routineId: string;
  version: number;
};

export type LocalPlanningSnapshot = {
  today: string;
  timezone: string;
  capacity: DailyCapacity;
  preferences: Record<string, ItemPreference>;
  recoveryReceipts: Record<string, RecoveryReceipt>;
  routineTemplates: Record<string, RoutineTemplate>;
  routineRuns: Record<string, RoutineRun>;
  reminders: Record<string, InAppReminder>;
  dueReminderIds: string[];
};

export type LocalRoutinePersistence = {
  version: 1;
  routineTemplates: Record<string, RoutineTemplate>;
  routineRuns: Record<string, RoutineRun>;
};

export type LocalPlanningService = {
  getSnapshot(): Readonly<LocalPlanningSnapshot>;
  subscribe(
    listener: (snapshot: Readonly<LocalPlanningSnapshot>) => void,
  ): () => void;
  setCapacity(command: CapacityCommand): {
    receipt: CapacityReceipt;
    replayed: boolean;
  };
  applyRecovery(
    references: PlanningSourceReference[],
    command: RecoveryCommand,
  ): { receipt: RecoveryReceipt; replayed: boolean };
  saveRoutine(command: RoutineTemplateCommand): {
    receipt: RoutineTemplateReceipt;
    replayed: boolean;
  };
  applyRoutine(command: RoutineRunCommand): {
    receipt: RoutineRunMutationReceipt;
    replayed: boolean;
  };
  applyReminder(
    references: PlanningSourceReference[],
    command: ReminderCommand,
  ): { receipt: ReminderReceipt; replayed: boolean };
  refresh(
    references: PlanningSourceReference[],
  ): Readonly<LocalPlanningSnapshot>;
  reset(): Readonly<LocalPlanningSnapshot>;
};

type LocalPlanningState = {
  capacity: DailyCapacity;
  capacityReceipts: Record<string, CapacityReceipt>;
  recovery: RecoveryState;
  routineTemplates: Record<string, RoutineTemplate>;
  routineTemplateReceipts: Record<string, RoutineTemplateReceipt>;
  routines: RoutineState;
  reminders: ReminderState;
};

export type LocalPlanningOptions = {
  clock: () => Date;
  timezone: string;
  initialCapacity?: DailyCapacity;
  initialRoutines?: LocalRoutinePersistence;
};

const defaultCapacity: DailyCapacity = { maxItems: 5, maxMinutes: 180 };

function timezoneDate(now: Date, timezone: string): string {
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

function freeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach((child) => freeze(child));
  }
  return value;
}

function initialState(
  capacity: DailyCapacity,
  routines?: LocalRoutinePersistence,
): LocalPlanningState {
  return {
    capacity: { ...capacity },
    capacityReceipts: {},
    recovery: emptyRecoveryState(),
    routineTemplates: structuredClone(routines?.routineTemplates ?? {}),
    routineTemplateReceipts: {},
    routines: routines
      ? {
          runs: structuredClone(routines.routineRuns),
          receipts: {},
          mutationReceipts: {},
        }
      : emptyRoutineState(),
    reminders: emptyReminderState(),
  };
}

export function parseLocalRoutinePersistence(
  value: unknown,
): LocalRoutinePersistence | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Partial<LocalRoutinePersistence>;
  if (
    candidate.version !== 1 ||
    !candidate.routineTemplates ||
    typeof candidate.routineTemplates !== "object" ||
    Array.isArray(candidate.routineTemplates) ||
    !candidate.routineRuns ||
    typeof candidate.routineRuns !== "object" ||
    Array.isArray(candidate.routineRuns)
  ) {
    return null;
  }
  try {
    for (const [id, template] of Object.entries(candidate.routineTemplates)) {
      if (
        id !== template.id ||
        template.title.length > 80 ||
        template.steps.length > 50 ||
        template.steps.some((step) => step.title.length > 160)
      )
        return null;
      validateTemplate(template);
    }
    if (
      Object.keys(candidate.routineTemplates).length > 20 ||
      Object.keys(candidate.routineRuns).length > 60
    )
      return null;
    for (const [id, run] of Object.entries(candidate.routineRuns)) {
      if (
        id !== run.id ||
        !run.routineId ||
        !run.title.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(run.localDate) ||
        !["open", "deferred", "complete"].includes(run.state) ||
        !Array.isArray(run.steps) ||
        run.title.length > 80 ||
        run.steps.length > 50 ||
        run.steps.some(
          (step) =>
            !step.id ||
            !step.title.trim() ||
            step.title.length > 160 ||
            typeof step.complete !== "boolean",
        )
      ) {
        return null;
      }
    }
  } catch {
    return null;
  }
  return structuredClone(candidate as LocalRoutinePersistence);
}

function capacityFingerprint(capacity: DailyCapacity): string {
  return JSON.stringify([capacity.maxItems, capacity.maxMinutes]);
}

function validateCapacity(capacity: DailyCapacity): void {
  for (const value of [capacity.maxItems, capacity.maxMinutes]) {
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      throw new Error("Capacity values must be non-negative whole numbers.");
    }
  }
}

function templateFingerprint(template: RoutineTemplate): string {
  return JSON.stringify([
    template.id,
    template.version,
    template.title,
    template.timezone,
    template.visibility,
    template.estimatedMinutes,
    template.recurrence,
    template.steps,
    template.archived,
  ]);
}

function validateTemplate(template: RoutineTemplate): void {
  if (!template.id || !template.title.trim()) {
    throw new Error("Routine id and title are required.");
  }
  if (
    template.steps.length === 0 ||
    new Set(template.steps.map((step) => step.id)).size !==
      template.steps.length ||
    template.steps.some((step) => !step.id || !step.title.trim())
  ) {
    throw new Error("Routine steps must have unique ids and titles.");
  }
  timezoneDate(new Date(0), template.timezone);
}

export function createLocalPlanningService(
  options: LocalPlanningOptions,
): LocalPlanningService {
  timezoneDate(options.clock(), options.timezone);
  const startingCapacity = {
    ...(options.initialCapacity ?? defaultCapacity),
  };
  validateCapacity(startingCapacity);
  let state = initialState(startingCapacity, options.initialRoutines);
  const listeners = new Set<
    (snapshot: Readonly<LocalPlanningSnapshot>) => void
  >();

  const snapshot = (): Readonly<LocalPlanningSnapshot> => {
    const value: LocalPlanningSnapshot = structuredClone({
      today: timezoneDate(options.clock(), options.timezone),
      timezone: options.timezone,
      capacity: state.capacity,
      preferences: state.recovery.preferences,
      recoveryReceipts: state.recovery.receipts,
      routineTemplates: state.routineTemplates,
      routineRuns: state.routines.runs,
      reminders: state.reminders.reminders,
      dueReminderIds: Object.values(state.reminders.reminders)
        .filter((reminder) => reminder.status === "due")
        .map((reminder) => reminder.id)
        .sort(),
    });
    return freeze(value);
  };

  const publish = () => {
    const current = snapshot();
    listeners.forEach((listener) => listener(current));
    return current;
  };

  return {
    getSnapshot: snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setCapacity(command) {
      if (!command.requestId)
        throw new Error("Capacity requestId is required.");
      validateCapacity(command.capacity);
      const fingerprint = capacityFingerprint(command.capacity);
      const previous = state.capacityReceipts[command.requestId];
      if (previous) {
        if (previous.fingerprint !== fingerprint) {
          throw new Error(
            "Capacity requestId was already used for another command.",
          );
        }
        return { receipt: previous, replayed: true };
      }
      const receipt: CapacityReceipt = {
        requestId: command.requestId,
        fingerprint,
        capacity: { ...command.capacity },
      };
      state = {
        ...state,
        capacity: { ...command.capacity },
        capacityReceipts: {
          ...state.capacityReceipts,
          [command.requestId]: receipt,
        },
      };
      publish();
      return { receipt, replayed: false };
    },
    applyRecovery(references, command) {
      const result = applyRecoveryCommand(state.recovery, references, command);
      if (!result.replayed) {
        state = { ...state, recovery: result.state };
        publish();
      }
      return { receipt: result.receipt, replayed: result.replayed };
    },
    saveRoutine(command) {
      if (!command.requestId) throw new Error("Routine requestId is required.");
      validateTemplate(command.template);
      const fingerprint = templateFingerprint(command.template);
      const previous = state.routineTemplateReceipts[command.requestId];
      if (previous) {
        if (previous.fingerprint !== fingerprint) {
          throw new Error(
            "Routine requestId was already used for another command.",
          );
        }
        return { receipt: previous, replayed: true };
      }
      const existing = state.routineTemplates[command.template.id];
      if (existing && command.template.version <= existing.version) {
        throw new Error("Routine version must increase when editing.");
      }
      const receipt: RoutineTemplateReceipt = {
        requestId: command.requestId,
        fingerprint,
        routineId: command.template.id,
        version: command.template.version,
      };
      state = {
        ...state,
        routineTemplates: {
          ...state.routineTemplates,
          [command.template.id]: structuredClone(command.template),
        },
        routineTemplateReceipts: {
          ...state.routineTemplateReceipts,
          [command.requestId]: receipt,
        },
      };
      publish();
      return { receipt, replayed: false };
    },
    applyRoutine(command) {
      const result = applyRoutineRunCommand(state.routines, command);
      if (!result.replayed) {
        state = { ...state, routines: result.state };
        publish();
      }
      return { receipt: result.receipt, replayed: result.replayed };
    },
    applyReminder(references, command) {
      const result = applyReminderCommand(state.reminders, references, command);
      if (!result.replayed) {
        state = { ...state, reminders: result.state };
        publish();
      }
      return { receipt: result.receipt, replayed: result.replayed };
    },
    refresh(references) {
      const now = options.clock();
      let routines = state.routines;
      for (const template of Object.values(state.routineTemplates)) {
        const date = routineDate(template, now);
        const result = ensureRoutineRun(
          routines,
          template,
          date,
          `local-routine:${template.id}:${template.version}:${date}`,
        );
        routines = result.state;
      }

      const referenceByKey = new Map(
        references.map((reference) => [reference.key, reference]),
      );
      let reminderChanged = false;
      const reminders = Object.fromEntries(
        Object.entries(state.reminders.reminders).map(([id, reminder]) => {
          const next = refreshReminder(
            reminder,
            referenceByKey.get(reminder.sourceKey),
            now,
          );
          if (
            next.status !== reminder.status ||
            next.clearedReason !== reminder.clearedReason
          ) {
            reminderChanged = true;
          }
          return [id, next];
        }),
      );
      const routineChanged = routines !== state.routines;
      if (routineChanged || reminderChanged) {
        state = {
          ...state,
          routines,
          reminders: reminderChanged
            ? { ...state.reminders, reminders }
            : state.reminders,
        };
        return publish();
      }
      return snapshot();
    },
    reset() {
      state = initialState(startingCapacity);
      return publish();
    },
  };
}
