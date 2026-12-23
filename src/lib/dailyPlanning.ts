import {
  agendaDate,
  validAgendaDate,
  type AgendaItem,
  type AgendaSource,
  type PrioritizedAgendaItem,
} from "./agenda";

export type DailyCapacity = {
  maxItems: number | null;
  maxMinutes: number | null;
};

export type DailyPlan = {
  now: PrioritizedAgendaItem[];
  later: PrioritizedAgendaItem[];
  plannedMinutes: number;
  capacityExceeded: boolean;
};

export type NextSelection = {
  item: PrioritizedAgendaItem | null;
  reason: string;
};

export function eligibleDailyItems(
  items: PrioritizedAgendaItem[],
  preferences: Record<string, ItemPreference>,
  today: string,
): PrioritizedAgendaItem[] {
  if (!validAgendaDate(today)) throw new Error("Today is invalid.");
  return items.filter((item) => {
    if (item.status !== "open") return false;
    const preference = preferences[item.id];
    if (!preference) return true;
    if (preference.discarded || preference.waiting) return false;
    return !preference.deferUntil || preference.deferUntil <= today;
  });
}

export function explicitWaitingItems(
  items: PrioritizedAgendaItem[],
  preferences: Record<string, ItemPreference>,
): PrioritizedAgendaItem[] {
  return items.filter((item) => {
    if (item.status !== "open") return false;
    const preference = preferences[item.id];
    return Boolean(preference?.waiting && !preference.discarded);
  });
}

export function recoveryTrigger(
  overdueCount: number,
  lastActiveAt: Date | null,
  now: Date,
  inactivityDays = 7,
): { offer: boolean; reason: string | null } {
  if (overdueCount >= 2) {
    return { offer: true, reason: "Several overdue items need a quick reset." };
  }
  if (
    lastActiveAt &&
    now.getTime() - lastActiveAt.getTime() >= inactivityDays * 86_400_000
  ) {
    return { offer: true, reason: "Welcome back. Review what still matters." };
  }
  return { offer: false, reason: null };
}

export function buildDailyPlan(
  items: PrioritizedAgendaItem[],
  capacity: DailyCapacity,
  pinnedId: string | null = null,
): DailyPlan {
  if (
    (capacity.maxItems !== null && capacity.maxItems < 0) ||
    (capacity.maxMinutes !== null && capacity.maxMinutes < 0)
  ) {
    throw new Error("Daily capacity cannot be negative.");
  }
  const candidates = items.filter((item) => item.status === "open");
  const pinned = pinnedId
    ? candidates.find((item) => item.id === pinnedId)
    : undefined;
  const ordered = pinned
    ? [pinned, ...candidates.filter((item) => item.id !== pinned.id)]
    : candidates;
  const now: PrioritizedAgendaItem[] = [];
  const later: PrioritizedAgendaItem[] = [];
  let plannedMinutes = 0;

  for (const item of ordered) {
    const minutes = item.estimatedMinutes ?? 0;
    const isPinned = item.id === pinned?.id;
    const fitsItems =
      capacity.maxItems === null || now.length < capacity.maxItems;
    const fitsMinutes =
      capacity.maxMinutes === null ||
      plannedMinutes + minutes <= capacity.maxMinutes;
    if (isPinned || (fitsItems && fitsMinutes)) {
      now.push(item);
      plannedMinutes += minutes;
    } else {
      later.push(item);
    }
  }

  return {
    now,
    later,
    plannedMinutes,
    capacityExceeded:
      (capacity.maxItems !== null && now.length > capacity.maxItems) ||
      (capacity.maxMinutes !== null && plannedMinutes > capacity.maxMinutes),
  };
}

export function selectNext(
  plan: DailyPlan,
  pinnedId: string | null = null,
): NextSelection {
  const selected = plan.now[0] ?? null;
  if (!selected) {
    return {
      item: null,
      reason: "Nothing is planned within today's capacity.",
    };
  }
  if (selected.id === pinnedId) {
    return { item: selected, reason: "You pinned this as today's focus." };
  }
  if (selected.priority === "overdue") {
    return { item: selected, reason: "This is the earliest overdue item." };
  }
  if (selected.priority === "today") {
    return { item: selected, reason: "This is the next item due today." };
  }
  return {
    item: selected,
    reason: "This is the next upcoming item that fits.",
  };
}

export type RecoveryAction =
  "keep-today" | "reschedule" | "waiting" | "discard";

export type PlanningSourceReference = {
  key: string;
  source: AgendaSource;
  sourceId: string;
  sourceVersion: number | null;
  accessible: boolean;
  state: "open" | "complete" | "discarded";
  allowedRecoveryActions: RecoveryAction[];
};

export type ItemPreference = {
  sourceKey: string;
  pinnedDate: string | null;
  deferUntil: string | null;
  waiting: boolean;
  discarded: boolean;
};

export type RecoveryCommand = {
  requestId: string;
  action: RecoveryAction;
  sourceKeys: string[];
  today: string;
  rescheduleDate?: string;
};

export type RecoveryStep = {
  sourceKey: string;
  state: "confirmed" | "skipped";
  reason: string;
};

export type RecoveryReceipt = {
  requestId: string;
  fingerprint: string;
  action: RecoveryAction;
  steps: RecoveryStep[];
};

export type RecoveryState = {
  preferences: Record<string, ItemPreference>;
  receipts: Record<string, RecoveryReceipt>;
};

export const emptyRecoveryState = (): RecoveryState => ({
  preferences: {},
  receipts: {},
});

function recoveryFingerprint(command: RecoveryCommand): string {
  return JSON.stringify([
    command.action,
    [...new Set(command.sourceKeys)],
    command.today,
    command.rescheduleDate ?? null,
  ]);
}

export function applyRecoveryCommand(
  state: RecoveryState,
  references: PlanningSourceReference[],
  command: RecoveryCommand,
): { state: RecoveryState; receipt: RecoveryReceipt; replayed: boolean } {
  if (!command.requestId) throw new Error("Recovery requestId is required.");
  if (!validAgendaDate(command.today)) throw new Error("Today is invalid.");
  if (
    command.action === "reschedule" &&
    (!command.rescheduleDate || !validAgendaDate(command.rescheduleDate))
  ) {
    throw new Error("A valid reschedule date is required.");
  }
  const fingerprint = recoveryFingerprint(command);
  const previous = state.receipts[command.requestId];
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      throw new Error(
        "Recovery requestId was already used for another command.",
      );
    }
    return { state, receipt: previous, replayed: true };
  }

  const referenceByKey = new Map(
    references.map((reference) => [reference.key, reference]),
  );
  const preferences = { ...state.preferences };
  const steps: RecoveryStep[] = [];
  for (const sourceKey of new Set(command.sourceKeys)) {
    const reference = referenceByKey.get(sourceKey);
    if (!reference) {
      steps.push({ sourceKey, state: "skipped", reason: "Source is missing." });
      continue;
    }
    if (!reference.accessible) {
      steps.push({
        sourceKey,
        state: "skipped",
        reason: "Source access is unavailable.",
      });
      continue;
    }
    if (reference.state !== "open") {
      steps.push({
        sourceKey,
        state: "skipped",
        reason: "Item is no longer open.",
      });
      continue;
    }
    if (!reference.allowedRecoveryActions.includes(command.action)) {
      steps.push({
        sourceKey,
        state: "skipped",
        reason: "This source does not support that action.",
      });
      continue;
    }

    const current = preferences[sourceKey] ?? {
      sourceKey,
      pinnedDate: null,
      deferUntil: null,
      waiting: false,
      discarded: false,
    };
    preferences[sourceKey] = {
      ...current,
      pinnedDate:
        command.action === "keep-today" ? command.today : current.pinnedDate,
      deferUntil:
        command.action === "reschedule"
          ? (command.rescheduleDate ?? null)
          : current.deferUntil,
      waiting: command.action === "waiting" ? true : current.waiting,
      discarded: command.action === "discard" ? true : current.discarded,
    };
    steps.push({ sourceKey, state: "confirmed", reason: "Preference saved." });
  }
  const receipt: RecoveryReceipt = {
    requestId: command.requestId,
    fingerprint,
    action: command.action,
    steps,
  };
  return {
    state: {
      preferences,
      receipts: { ...state.receipts, [command.requestId]: receipt },
    },
    receipt,
    replayed: false,
  };
}

export type RoutineRecurrence =
  { kind: "daily" } | { kind: "weekdays" } | { kind: "weekly"; days: number[] };

export type RoutineTemplate = {
  id: string;
  version: number;
  title: string;
  timezone: string;
  visibility: "personal" | "household";
  estimatedMinutes: number | null;
  recurrence: RoutineRecurrence;
  steps: Array<{ id: string; title: string }>;
  archived: boolean;
};

export type RoutineRun = {
  id: string;
  routineId: string;
  routineVersion: number;
  localDate: string;
  title: string;
  visibility: "personal" | "household";
  estimatedMinutes: number | null;
  steps: Array<{ id: string; title: string; complete: boolean }>;
  state: "open" | "deferred" | "complete";
};

export type RoutineReceipt = {
  requestId: string;
  fingerprint: string;
  runId: string | null;
  state: "created" | "existing" | "not-applicable";
};

export type RoutineState = {
  runs: Record<string, RoutineRun>;
  receipts: Record<string, RoutineReceipt>;
  mutationReceipts: Record<string, RoutineRunMutationReceipt>;
};

export const emptyRoutineState = (): RoutineState => ({
  runs: {},
  receipts: {},
  mutationReceipts: {},
});

function timezoneDate(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (kind: "year" | "month" | "day") =>
    parts.find((part) => part.type === kind)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function routineDate(template: RoutineTemplate, now: Date): string {
  return timezoneDate(now, template.timezone);
}

function dayOfWeek(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function routineAppliesOn(
  template: RoutineTemplate,
  date: string,
): boolean {
  if (template.archived || !validAgendaDate(date)) return false;
  const day = dayOfWeek(date);
  if (template.recurrence.kind === "daily") return true;
  if (template.recurrence.kind === "weekdays") return day >= 1 && day <= 5;
  return template.recurrence.days.includes(day);
}

function routineFingerprint(template: RoutineTemplate, date: string): string {
  return JSON.stringify([template.id, template.version, date]);
}

export function ensureRoutineRun(
  state: RoutineState,
  template: RoutineTemplate,
  localDate: string,
  requestId: string,
): { state: RoutineState; receipt: RoutineReceipt; replayed: boolean } {
  if (!requestId) throw new Error("Routine requestId is required.");
  if (!validAgendaDate(localDate)) throw new Error("Routine date is invalid.");
  const fingerprint = routineFingerprint(template, localDate);
  const previous = state.receipts[requestId];
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      throw new Error(
        "Routine requestId was already used for another command.",
      );
    }
    return { state, receipt: previous, replayed: true };
  }
  const runId = `${template.id}:${localDate}`;
  const existing = state.runs[runId];
  const applies = routineAppliesOn(template, localDate);
  const receipt: RoutineReceipt = {
    requestId,
    fingerprint,
    runId: applies ? runId : null,
    state: existing ? "existing" : applies ? "created" : "not-applicable",
  };
  const runs = { ...state.runs };
  if (applies && !existing) {
    runs[runId] = {
      id: runId,
      routineId: template.id,
      routineVersion: template.version,
      localDate,
      title: template.title,
      visibility: template.visibility,
      estimatedMinutes: template.estimatedMinutes,
      steps: template.steps.map((step) => ({ ...step, complete: false })),
      state: "open",
    };
  }
  return {
    state: {
      runs,
      receipts: { ...state.receipts, [requestId]: receipt },
      mutationReceipts: state.mutationReceipts,
    },
    receipt,
    replayed: false,
  };
}

export type RoutineRunCommand =
  | {
      requestId: string;
      action: "complete-step";
      runId: string;
      stepId: string;
    }
  | {
      requestId: string;
      action: "defer" | "complete";
      runId: string;
    };

export type RoutineRunMutationReceipt = {
  requestId: string;
  fingerprint: string;
  runId: string;
  state: "confirmed" | "skipped";
  reason: string;
};

function routineMutationFingerprint(command: RoutineRunCommand): string {
  return command.action === "complete-step"
    ? JSON.stringify([command.action, command.runId, command.stepId])
    : JSON.stringify([command.action, command.runId]);
}

export function applyRoutineRunCommand(
  state: RoutineState,
  command: RoutineRunCommand,
): {
  state: RoutineState;
  receipt: RoutineRunMutationReceipt;
  replayed: boolean;
} {
  if (!command.requestId) throw new Error("Routine requestId is required.");
  const fingerprint = routineMutationFingerprint(command);
  const previous = state.mutationReceipts[command.requestId];
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      throw new Error(
        "Routine requestId was already used for another command.",
      );
    }
    return { state, receipt: previous, replayed: true };
  }

  const current = state.runs[command.runId];
  let next = current;
  let result: Pick<RoutineRunMutationReceipt, "state" | "reason">;
  if (!current) {
    result = { state: "skipped", reason: "Routine run is missing." };
  } else if (current.state === "complete") {
    result = { state: "skipped", reason: "Routine run is already complete." };
  } else if (command.action === "complete-step") {
    if (!current.steps.some((step) => step.id === command.stepId)) {
      result = { state: "skipped", reason: "Routine step is missing." };
    } else {
      const steps = current.steps.map((step) =>
        step.id === command.stepId ? { ...step, complete: true } : step,
      );
      next = {
        ...current,
        steps,
        state: steps.every((step) => step.complete) ? "complete" : "open",
      };
      result = { state: "confirmed", reason: "Routine step completed." };
    }
  } else {
    next = {
      ...current,
      state: command.action === "defer" ? "deferred" : "complete",
    };
    result = {
      state: "confirmed",
      reason:
        command.action === "defer"
          ? "Routine run deferred."
          : "Routine run completed.",
    };
  }
  const receipt: RoutineRunMutationReceipt = {
    requestId: command.requestId,
    fingerprint,
    runId: command.runId,
    ...result,
  };
  return {
    state: {
      runs: next ? { ...state.runs, [command.runId]: next } : state.runs,
      receipts: state.receipts,
      mutationReceipts: {
        ...state.mutationReceipts,
        [command.requestId]: receipt,
      },
    },
    receipt,
    replayed: false,
  };
}

export type ReminderStatus = "scheduled" | "due" | "snoozed" | "cleared";

export type InAppReminder = {
  id: string;
  sourceKey: string;
  sourceVersion: number | null;
  dueAt: string;
  timezone: string;
  status: ReminderStatus;
  clearedReason: string | null;
};

export type ReminderCommand =
  | {
      requestId: string;
      action: "schedule";
      reminderId: string;
      sourceKey: string;
      dueAt: string;
      timezone: string;
    }
  | {
      requestId: string;
      action: "snooze";
      reminderId: string;
      dueAt: string;
      timezone: string;
    }
  | { requestId: string; action: "clear"; reminderId: string };

export type ReminderReceipt = {
  requestId: string;
  fingerprint: string;
  reminderId: string;
  state: "confirmed" | "skipped";
  reason: string;
};

export type ReminderState = {
  reminders: Record<string, InAppReminder>;
  receipts: Record<string, ReminderReceipt>;
};

export const emptyReminderState = (): ReminderState => ({
  reminders: {},
  receipts: {},
});

function reminderFingerprint(command: ReminderCommand): string {
  return command.action === "clear"
    ? JSON.stringify([command.action, command.reminderId])
    : command.action === "snooze"
      ? JSON.stringify([
          command.action,
          command.reminderId,
          command.dueAt,
          command.timezone,
        ])
      : JSON.stringify([
          command.action,
          command.reminderId,
          command.sourceKey,
          command.dueAt,
          command.timezone,
        ]);
}

function validInstant(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

function validTimezone(value: string): boolean {
  try {
    timezoneDate(new Date(0), value);
    return true;
  } catch {
    return false;
  }
}

export function applyReminderCommand(
  state: ReminderState,
  references: PlanningSourceReference[],
  command: ReminderCommand,
): { state: ReminderState; receipt: ReminderReceipt; replayed: boolean } {
  if (!command.requestId) throw new Error("Reminder requestId is required.");
  const fingerprint = reminderFingerprint(command);
  const previous = state.receipts[command.requestId];
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      throw new Error(
        "Reminder requestId was already used for another command.",
      );
    }
    return { state, receipt: previous, replayed: true };
  }
  if (
    command.action !== "clear" &&
    (!validInstant(command.dueAt) || !validTimezone(command.timezone))
  ) {
    throw new Error("Reminder time or timezone is invalid.");
  }

  const reminders = { ...state.reminders };
  let result: Omit<ReminderReceipt, "requestId" | "fingerprint">;
  if (command.action === "schedule") {
    const reference = references.find((item) => item.key === command.sourceKey);
    if (!reference) {
      result = {
        reminderId: command.reminderId,
        state: "skipped",
        reason: "Source is missing.",
      };
    } else if (!reference.accessible || reference.state !== "open") {
      result = {
        reminderId: command.reminderId,
        state: "skipped",
        reason: "Source is not accessible and open.",
      };
    } else {
      reminders[command.reminderId] = {
        id: command.reminderId,
        sourceKey: command.sourceKey,
        sourceVersion: reference.sourceVersion,
        dueAt: command.dueAt,
        timezone: command.timezone,
        status: "scheduled",
        clearedReason: null,
      };
      result = {
        reminderId: command.reminderId,
        state: "confirmed",
        reason: "In-app reminder scheduled.",
      };
    }
  } else {
    const reminder = reminders[command.reminderId];
    if (!reminder) {
      result = {
        reminderId: command.reminderId,
        state: "skipped",
        reason: "Reminder is missing.",
      };
    } else if (command.action === "snooze") {
      reminders[command.reminderId] = {
        ...reminder,
        dueAt: command.dueAt,
        timezone: command.timezone,
        status: "snoozed",
        clearedReason: null,
      };
      result = {
        reminderId: command.reminderId,
        state: "confirmed",
        reason: "In-app reminder snoozed.",
      };
    } else {
      reminders[command.reminderId] = {
        ...reminder,
        status: "cleared",
        clearedReason: "Cleared by user.",
      };
      result = {
        reminderId: command.reminderId,
        state: "confirmed",
        reason: "In-app reminder cleared.",
      };
    }
  }
  const receipt: ReminderReceipt = {
    requestId: command.requestId,
    fingerprint,
    ...result,
  };
  return {
    state: {
      reminders,
      receipts: { ...state.receipts, [command.requestId]: receipt },
    },
    receipt,
    replayed: false,
  };
}

export function refreshReminder(
  reminder: InAppReminder,
  reference: PlanningSourceReference | undefined,
  now: Date,
): InAppReminder {
  if (reminder.status === "cleared") return reminder;
  if (!reference || !reference.accessible) {
    return {
      ...reminder,
      status: "cleared",
      clearedReason: "Access unavailable.",
    };
  }
  if (reference.state !== "open") {
    return {
      ...reminder,
      status: "cleared",
      clearedReason: "Source is closed.",
    };
  }
  if (reference.sourceVersion !== reminder.sourceVersion) {
    return {
      ...reminder,
      status: "cleared",
      clearedReason: "Source changed.",
    };
  }
  if (now.getTime() >= Date.parse(reminder.dueAt)) {
    return { ...reminder, status: "due", clearedReason: null };
  }
  return reminder;
}

export function reminderLocalDate(
  reminder: InAppReminder,
  now: Date = new Date(reminder.dueAt),
): string {
  return timezoneDate(now, reminder.timezone);
}

export function agendaItemReference(
  item: AgendaItem,
  options: {
    accessible?: boolean;
    allowedRecoveryActions?: RecoveryAction[];
  } = {},
): PlanningSourceReference {
  return {
    key: item.id,
    source: item.source,
    sourceId: item.sourceId,
    sourceVersion: null,
    accessible: options.accessible ?? true,
    state: item.status === "open" ? "open" : "complete",
    allowedRecoveryActions: options.allowedRecoveryActions ?? [
      "keep-today",
      "reschedule",
      "waiting",
      "discard",
    ],
  };
}

export function itemDateForPlanning(
  item: AgendaItem,
  timezone: string,
): string {
  return agendaDate(item, timezone);
}
