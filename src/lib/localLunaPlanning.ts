import { validAgendaDate } from "./agenda";
import {
  validateCaptureCommand,
  type CaptureCommand,
  type CaptureVisibility,
} from "./capture";
import type {
  DailyCapacity,
  RecoveryAction,
  RecoveryCommand,
  ReminderCommand,
  RoutineRunCommand,
  RoutineTemplate,
} from "./dailyPlanning";

type PlanningSensitivity = "standard" | "health";
type ReviewVisibility = CaptureVisibility | "mixed";

type DraftBase = {
  sensitivity: PlanningSensitivity;
};

export type LocalLunaPlanningDraft =
  | (DraftBase & {
      action: "inbox.capture";
      title: string;
      details: string;
      visibility: CaptureVisibility;
      date: string | null;
      time: string | null;
      timezone: string;
      estimatedMinutes: number | null;
      assigneeId: string | null;
    })
  | (DraftBase & {
      action: "home.capture-task";
      title: string;
      details: string;
      date: string | null;
      timezone: string;
      assigneeId: string | null;
    })
  | (DraftBase & {
      action: "today.update-capacity";
      capacity: DailyCapacity;
    })
  | (DraftBase & {
      action: "today.recover-overdue";
      recoveryAction: RecoveryAction;
      sourceKeys: string[];
      today: string;
      rescheduleDate?: string;
      visibility: ReviewVisibility;
    })
  | (DraftBase & {
      action: "reminder.schedule";
      reminderId: string;
      sourceKey: string;
      dueAt: string;
      timezone: string;
    })
  | (DraftBase & {
      action: "reminder.snooze";
      reminderId: string;
      dueAt: string;
      timezone: string;
    })
  | (DraftBase & {
      action: "reminder.clear";
      reminderId: string;
    })
  | (DraftBase & {
      action: "routine.create";
      template: RoutineTemplate;
    })
  | (DraftBase & {
      action: "routine.ensure-run";
      template: RoutineTemplate;
      localDate: string;
    })
  | (DraftBase & {
      action: "routine.run";
      runAction: "complete-step";
      runId: string;
      stepId: string;
      visibility: CaptureVisibility;
    })
  | (DraftBase & {
      action: "routine.run";
      runAction: "defer" | "complete";
      runId: string;
      visibility: CaptureVisibility;
    });

export type LocalCapacityUpdateCommand = {
  requestId: string;
  action: "update-daily-capacity";
  capacity: DailyCapacity;
};

export type LocalRoutineCreateCommand = {
  requestId: string;
  action: "create-routine";
  template: RoutineTemplate;
};

export type LocalRoutineRunEnsureCommand = {
  requestId: string;
  action: "ensure-routine-run";
  template: RoutineTemplate;
  localDate: string;
};

export type LocalLunaExecutionCommand =
  | { kind: "capture"; command: CaptureCommand }
  | { kind: "capacity"; command: LocalCapacityUpdateCommand }
  | { kind: "recovery"; command: RecoveryCommand }
  | { kind: "reminder"; command: ReminderCommand }
  | { kind: "routine-create"; command: LocalRoutineCreateCommand }
  | { kind: "routine-ensure-run"; command: LocalRoutineRunEnsureCommand }
  | { kind: "routine-run"; command: RoutineRunCommand };

export type LocalLunaProposalReview = {
  destination: "Inbox" | "Home" | "Today" | "Reminders" | "Routines";
  visibility: ReviewVisibility;
  date: string | null;
  time: string | null;
  affectedItemCount: number;
};

export type LocalLunaPlanningProposal = {
  id: string;
  revision: number;
  requestId: string;
  action: LocalLunaPlanningDraft["action"];
  status: "pending" | "confirmed";
  reviewRequired: true;
  review: LocalLunaProposalReview;
  draft: LocalLunaPlanningDraft;
};

export type ConfirmedLocalLunaExecution = {
  proposalId: string;
  proposalRevision: number;
  requestId: string;
  command: LocalLunaExecutionCommand;
};

export type LocalLunaPlanningErrorCode =
  | "INVALID_PROPOSAL"
  | "UNSUPPORTED_ACTION"
  | "HEALTH_CONTENT_DENIED"
  | "IDENTITY_REUSED"
  | "NOT_FOUND"
  | "STALE_REVISION"
  | "REVIEW_REQUIRED"
  | "ALREADY_CONFIRMED";

export class LocalLunaPlanningError extends Error {
  constructor(
    readonly code: LocalLunaPlanningErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LocalLunaPlanningError";
  }
}

export type LocalLunaPlanningService = {
  create(input: {
    proposalId: string;
    requestId: string;
    draft: LocalLunaPlanningDraft;
  }): LocalLunaPlanningProposal;
  revise(
    proposalId: string,
    expectedRevision: number,
    draft: LocalLunaPlanningDraft,
  ): LocalLunaPlanningProposal;
  confirm(
    proposalId: string,
    expectedRevision: number,
    confirmation: { reviewed: true },
  ): ConfirmedLocalLunaExecution;
  get(proposalId: string): LocalLunaPlanningProposal | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/;
const proposalIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

function planningError(
  code: LocalLunaPlanningErrorCode,
  message: string,
): never {
  throw new LocalLunaPlanningError(code, message);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach((child) => deepFreeze(child));
  }
  return value;
}

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function validInstant(value: string): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function assertIdentifier(value: string, label: string): void {
  if (!identifierPattern.test(value)) {
    planningError("INVALID_PROPOSAL", `${label} is invalid.`);
  }
}

function assertStandard(draft: LocalLunaPlanningDraft): void {
  if (!draft || typeof draft !== "object") {
    planningError("INVALID_PROPOSAL", "Proposal draft is invalid.");
  }
  if (draft.sensitivity === "health") {
    planningError(
      "HEALTH_CONTENT_DENIED",
      "Health content is unavailable to local Luna planning actions.",
    );
  }
  if (draft.sensitivity !== "standard") {
    planningError(
      "INVALID_PROPOSAL",
      "Proposal sensitivity must be classified before review.",
    );
  }
}

function assertNoHealthReference(value: string): void {
  if (/^health:/i.test(value)) {
    planningError(
      "HEALTH_CONTENT_DENIED",
      "Health references are unavailable to local Luna planning actions.",
    );
  }
}

function assertCapacity(capacity: DailyCapacity): void {
  if (!capacity || typeof capacity !== "object") {
    planningError("INVALID_PROPOSAL", "Daily capacity is invalid.");
  }
  const valid = (value: number | null, maximum: number) =>
    value === null ||
    (Number.isInteger(value) && value >= 0 && value <= maximum);
  if (!valid(capacity.maxItems, 100) || !valid(capacity.maxMinutes, 1440)) {
    planningError("INVALID_PROPOSAL", "Daily capacity is invalid.");
  }
}

function assertRoutine(template: RoutineTemplate): void {
  if (
    !template ||
    typeof template !== "object" ||
    typeof template.id !== "string" ||
    typeof template.title !== "string" ||
    typeof template.timezone !== "string" ||
    !Array.isArray(template.steps) ||
    !template.recurrence ||
    typeof template.recurrence !== "object"
  ) {
    planningError("INVALID_PROPOSAL", "Routine details are invalid.");
  }
  assertIdentifier(template.id, "Routine id");
  if (
    !Number.isInteger(template.version) ||
    template.version < 0 ||
    !template.title.trim() ||
    template.title.length > 160 ||
    !validTimezone(template.timezone) ||
    !["personal", "household"].includes(template.visibility) ||
    (template.estimatedMinutes !== null &&
      (!Number.isInteger(template.estimatedMinutes) ||
        template.estimatedMinutes < 1 ||
        template.estimatedMinutes > 1440)) ||
    template.steps.length < 1 ||
    template.steps.length > 30 ||
    template.steps.some(
      (step) =>
        !identifierPattern.test(step.id) ||
        !step.title.trim() ||
        step.title.length > 160,
    ) ||
    new Set(template.steps.map((step) => step.id)).size !==
      template.steps.length ||
    !["daily", "weekdays", "weekly"].includes(template.recurrence.kind) ||
    typeof template.archived !== "boolean"
  ) {
    planningError("INVALID_PROPOSAL", "Routine details are invalid.");
  }
  if (
    template.recurrence.kind === "weekly" &&
    (template.recurrence.days.length < 1 ||
      template.recurrence.days.some(
        (day) => !Number.isInteger(day) || day < 0 || day > 6,
      ) ||
      new Set(template.recurrence.days).size !==
        template.recurrence.days.length)
  ) {
    planningError("INVALID_PROPOSAL", "Routine recurrence is invalid.");
  }
}

function captureCommand(
  requestId: string,
  draft: Extract<
    LocalLunaPlanningDraft,
    { action: "inbox.capture" | "home.capture-task" }
  >,
): CaptureCommand {
  const command: CaptureCommand =
    draft.action === "inbox.capture"
      ? {
          requestId,
          title: draft.title,
          details: draft.details,
          destination: "inbox",
          visibility: draft.visibility,
          date: draft.date,
          time: draft.time,
          timezone: draft.timezone,
          estimatedMinutes: draft.estimatedMinutes,
          assigneeId: draft.assigneeId,
          destinationConfirmed: true,
          visibilityConfirmed: draft.visibility === "household",
        }
      : {
          requestId,
          title: draft.title,
          details: draft.details,
          destination: "home-task",
          visibility: "household",
          date: draft.date,
          time: null,
          timezone: draft.timezone,
          estimatedMinutes: null,
          assigneeId: draft.assigneeId,
          destinationConfirmed: true,
          visibilityConfirmed: true,
        };
  try {
    validateCaptureCommand(command);
  } catch (error) {
    planningError(
      "INVALID_PROPOSAL",
      error instanceof Error ? error.message : "Capture details are invalid.",
    );
  }
  return command;
}

function executionCommand(
  draft: LocalLunaPlanningDraft,
  requestId: string,
): LocalLunaExecutionCommand {
  assertStandard(draft);
  switch (draft.action) {
    case "inbox.capture":
    case "home.capture-task":
      return { kind: "capture", command: captureCommand(requestId, draft) };
    case "today.update-capacity":
      assertCapacity(draft.capacity);
      return {
        kind: "capacity",
        command: {
          requestId,
          action: "update-daily-capacity",
          capacity: clone(draft.capacity),
        },
      };
    case "today.recover-overdue": {
      if (
        !["keep-today", "reschedule", "waiting", "discard"].includes(
          draft.recoveryAction,
        ) ||
        !["personal", "household", "mixed"].includes(draft.visibility)
      ) {
        planningError("INVALID_PROPOSAL", "Recovery action is invalid.");
      }
      if (!validAgendaDate(draft.today)) {
        planningError("INVALID_PROPOSAL", "Recovery date is invalid.");
      }
      const sourceKeys = [...new Set(draft.sourceKeys)];
      if (sourceKeys.length < 1 || sourceKeys.length > 100) {
        planningError(
          "INVALID_PROPOSAL",
          "Recovery requires 1 to 100 affected items.",
        );
      }
      sourceKeys.forEach((key) => {
        assertIdentifier(key, "Recovery source");
        assertNoHealthReference(key);
      });
      if (
        draft.recoveryAction === "reschedule" &&
        (!draft.rescheduleDate || !validAgendaDate(draft.rescheduleDate))
      ) {
        planningError(
          "INVALID_PROPOSAL",
          "Recovery reschedule date is invalid.",
        );
      }
      return {
        kind: "recovery",
        command: {
          requestId,
          action: draft.recoveryAction,
          sourceKeys,
          today: draft.today,
          ...(draft.rescheduleDate
            ? { rescheduleDate: draft.rescheduleDate }
            : {}),
        },
      };
    }
    case "reminder.schedule":
      assertIdentifier(draft.reminderId, "Reminder id");
      assertIdentifier(draft.sourceKey, "Reminder source");
      assertNoHealthReference(draft.sourceKey);
      if (!validInstant(draft.dueAt) || !validTimezone(draft.timezone)) {
        planningError("INVALID_PROPOSAL", "Reminder timing is invalid.");
      }
      return {
        kind: "reminder",
        command: {
          requestId,
          action: "schedule",
          reminderId: draft.reminderId,
          sourceKey: draft.sourceKey,
          dueAt: draft.dueAt,
          timezone: draft.timezone,
        },
      };
    case "reminder.snooze":
      assertIdentifier(draft.reminderId, "Reminder id");
      if (!validInstant(draft.dueAt) || !validTimezone(draft.timezone)) {
        planningError("INVALID_PROPOSAL", "Reminder timing is invalid.");
      }
      return {
        kind: "reminder",
        command: {
          requestId,
          action: "snooze",
          reminderId: draft.reminderId,
          dueAt: draft.dueAt,
          timezone: draft.timezone,
        },
      };
    case "reminder.clear":
      assertIdentifier(draft.reminderId, "Reminder id");
      return {
        kind: "reminder",
        command: {
          requestId,
          action: "clear",
          reminderId: draft.reminderId,
        },
      };
    case "routine.create":
      assertRoutine(draft.template);
      return {
        kind: "routine-create",
        command: {
          requestId,
          action: "create-routine",
          template: clone(draft.template),
        },
      };
    case "routine.ensure-run":
      assertRoutine(draft.template);
      if (!validAgendaDate(draft.localDate)) {
        planningError("INVALID_PROPOSAL", "Routine run date is invalid.");
      }
      return {
        kind: "routine-ensure-run",
        command: {
          requestId,
          action: "ensure-routine-run",
          template: clone(draft.template),
          localDate: draft.localDate,
        },
      };
    case "routine.run":
      assertIdentifier(draft.runId, "Routine run id");
      if (!["complete-step", "defer", "complete"].includes(draft.runAction)) {
        planningError("INVALID_PROPOSAL", "Routine run action is invalid.");
      }
      if (draft.runAction === "complete-step") {
        assertIdentifier(draft.stepId, "Routine step id");
        return {
          kind: "routine-run",
          command: {
            requestId,
            action: "complete-step",
            runId: draft.runId,
            stepId: draft.stepId,
          },
        };
      }
      return {
        kind: "routine-run",
        command: {
          requestId,
          action: draft.runAction,
          runId: draft.runId,
        },
      };
    default:
      return planningError(
        "UNSUPPORTED_ACTION",
        "This planning mutation is not supported.",
      );
  }
}

function proposalReview(
  draft: LocalLunaPlanningDraft,
): LocalLunaProposalReview {
  switch (draft.action) {
    case "inbox.capture":
      return {
        destination: "Inbox",
        visibility: draft.visibility,
        date: draft.date,
        time: draft.time,
        affectedItemCount: 1,
      };
    case "home.capture-task":
      return {
        destination: "Home",
        visibility: "household",
        date: draft.date,
        time: null,
        affectedItemCount: 1,
      };
    case "today.update-capacity":
      return {
        destination: "Today",
        visibility: "personal",
        date: null,
        time: null,
        affectedItemCount: 1,
      };
    case "today.recover-overdue":
      return {
        destination: "Today",
        visibility: draft.visibility,
        date:
          draft.recoveryAction === "reschedule"
            ? (draft.rescheduleDate ?? null)
            : draft.today,
        time: null,
        affectedItemCount: new Set(draft.sourceKeys).size,
      };
    case "reminder.schedule":
    case "reminder.snooze":
      return {
        destination: "Reminders",
        visibility: "personal",
        date: draft.dueAt.slice(0, 10),
        time: draft.dueAt.slice(11, 16),
        affectedItemCount: 1,
      };
    case "reminder.clear":
      return {
        destination: "Reminders",
        visibility: "personal",
        date: null,
        time: null,
        affectedItemCount: 1,
      };
    case "routine.create":
      return {
        destination: "Routines",
        visibility: draft.template.visibility,
        date: null,
        time: null,
        affectedItemCount: draft.template.steps.length,
      };
    case "routine.ensure-run":
      return {
        destination: "Routines",
        visibility: draft.template.visibility,
        date: draft.localDate,
        time: null,
        affectedItemCount: draft.template.steps.length,
      };
    case "routine.run":
      return {
        destination: "Routines",
        visibility: draft.visibility,
        date: validAgendaDate(draft.runId.slice(-10))
          ? draft.runId.slice(-10)
          : null,
        time: null,
        affectedItemCount: 1,
      };
  }
}

function buildProposal(
  proposalId: string,
  requestId: string,
  revision: number,
  draftInput: LocalLunaPlanningDraft,
): LocalLunaPlanningProposal {
  if (!proposalIdPattern.test(proposalId)) {
    planningError("INVALID_PROPOSAL", "Proposal id is invalid.");
  }
  if (!uuidPattern.test(requestId)) {
    planningError("INVALID_PROPOSAL", "Proposal requestId must be a UUID.");
  }
  const draft = clone(draftInput);
  executionCommand(draft, requestId);
  return deepFreeze({
    id: proposalId,
    revision,
    requestId,
    action: draft.action,
    status: "pending" as const,
    reviewRequired: true as const,
    review: proposalReview(draft),
    draft,
  }) as LocalLunaPlanningProposal;
}

export function createLocalLunaPlanningService(): LocalLunaPlanningService {
  const proposals = new Map<string, LocalLunaPlanningProposal>();
  const requestOwners = new Map<string, string>();

  const current = (proposalId: string) => {
    const proposal = proposals.get(proposalId);
    if (!proposal) planningError("NOT_FOUND", "Proposal was not found.");
    return proposal;
  };
  const expectRevision = (
    proposal: LocalLunaPlanningProposal,
    revision: number,
  ) => {
    if (proposal.revision !== revision) {
      planningError(
        "STALE_REVISION",
        "Proposal changed after this review. Review the latest revision.",
      );
    }
  };

  return {
    create({ proposalId, requestId, draft }) {
      if (proposals.has(proposalId) || requestOwners.has(requestId)) {
        planningError(
          "IDENTITY_REUSED",
          "Proposal or request identity is already in use.",
        );
      }
      const proposal = buildProposal(proposalId, requestId, 1, draft);
      proposals.set(proposalId, proposal);
      requestOwners.set(requestId, proposalId);
      return proposal;
    },
    revise(proposalId, expectedRevision, draft) {
      const proposal = current(proposalId);
      expectRevision(proposal, expectedRevision);
      if (proposal.status === "confirmed") {
        planningError(
          "ALREADY_CONFIRMED",
          "A confirmed proposal cannot be revised.",
        );
      }
      const revised = buildProposal(
        proposal.id,
        proposal.requestId,
        proposal.revision + 1,
        draft,
      );
      proposals.set(proposalId, revised);
      return revised;
    },
    confirm(proposalId, expectedRevision, confirmation) {
      const proposal = current(proposalId);
      expectRevision(proposal, expectedRevision);
      if (!confirmation || confirmation.reviewed !== true) {
        planningError(
          "REVIEW_REQUIRED",
          "Review and explicitly confirm this proposal before execution.",
        );
      }
      const confirmed = deepFreeze({
        ...proposal,
        status: "confirmed" as const,
      }) as LocalLunaPlanningProposal;
      proposals.set(proposalId, confirmed);
      return deepFreeze({
        proposalId: confirmed.id,
        proposalRevision: confirmed.revision,
        requestId: confirmed.requestId,
        command: executionCommand(confirmed.draft, confirmed.requestId),
      }) as ConfirmedLocalLunaExecution;
    },
    get(proposalId) {
      return proposals.get(proposalId) ?? null;
    },
  };
}
