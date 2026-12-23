import type { AgendaCapability, AgendaItem, AgendaSource } from "./agenda";

export const AGENDA_ACTION_CAPABILITIES: Readonly<
  Record<AgendaSource, readonly AgendaCapability[]>
> = {
  home: ["complete", "reschedule"],
  fitness: [],
  health: [],
  travel: [],
  inbox: ["complete", "defer", "reschedule", "delegate", "discard"],
  routine: ["complete", "defer"],
};

export type AgendaActionCommand = {
  requestId: string;
  action: AgendaCapability;
  source: AgendaSource;
  sourceId: string;
  sourceVersion: number | null;
  date?: string;
  assigneeId?: string | null;
};

export type AgendaActionTarget = {
  source: AgendaSource;
  sourceId: string;
  sourceVersion: number | null;
  accessible: boolean;
  state: "open" | "waiting" | "complete" | "discarded";
  capabilities: AgendaCapability[];
};

export type AgendaActionResult = {
  sourceVersion: number | null;
};

export type AgendaActionReceipt = {
  requestId: string;
  action: AgendaCapability;
  source: AgendaSource;
  sourceId: string;
  state: "confirmed" | "failed" | "unsupported";
  message: string;
  sourceVersion: number | null;
};

export type AgendaActionContext = {
  command: Readonly<AgendaActionCommand>;
  target: Readonly<AgendaActionTarget>;
};

export type AgendaActionHandler = {
  source: AgendaSource;
  capabilities: readonly AgendaCapability[];
  execute(context: AgendaActionContext): Promise<AgendaActionResult>;
};

export type AgendaActionDispatcher = {
  execute(command: AgendaActionCommand): Promise<AgendaActionReceipt>;
  getReceipt(requestId: string): AgendaActionReceipt | null;
};

function commandFingerprint(command: AgendaActionCommand): string {
  return JSON.stringify([
    command.action,
    command.source,
    command.sourceId,
    command.sourceVersion,
    command.date ?? null,
    command.assigneeId ?? null,
  ]);
}

function copyCommand(command: AgendaActionCommand): AgendaActionCommand {
  return {
    requestId: command.requestId,
    action: command.action,
    source: command.source,
    sourceId: command.sourceId,
    sourceVersion: command.sourceVersion,
    ...(command.date === undefined ? {} : { date: command.date }),
    ...(command.assigneeId === undefined
      ? {}
      : { assigneeId: command.assigneeId }),
  };
}

function failure(
  command: AgendaActionCommand,
  state: "failed" | "unsupported",
  message: string,
): AgendaActionReceipt {
  return {
    requestId: command.requestId,
    action: command.action,
    source: command.source,
    sourceId: command.sourceId,
    state,
    message,
    sourceVersion: command.sourceVersion,
  };
}

export function createAgendaActionDispatcher(options: {
  resolveTarget(
    command: Readonly<AgendaActionCommand>,
  ): Promise<AgendaActionTarget | null>;
  handlers: AgendaActionHandler[];
}): AgendaActionDispatcher {
  const handlers = new Map(
    options.handlers.map((handler) => [handler.source, handler]),
  );
  const fingerprints = new Map<string, string>();
  const receipts = new Map<string, AgendaActionReceipt>();
  const inFlight = new Map<string, Promise<AgendaActionReceipt>>();

  const executeAttempt = async (
    command: AgendaActionCommand,
  ): Promise<AgendaActionReceipt> => {
    const registered = AGENDA_ACTION_CAPABILITIES[command.source];
    const handler = handlers.get(command.source);
    if (
      !registered.includes(command.action) ||
      !handler?.capabilities.includes(command.action)
    ) {
      return failure(
        command,
        "unsupported",
        "This source does not support that action.",
      );
    }
    const target = await options.resolveTarget(command);
    if (!target || !target.accessible) {
      return failure(command, "failed", "Source access is unavailable.");
    }
    if (
      target.source !== command.source ||
      target.sourceId !== command.sourceId
    ) {
      return failure(command, "failed", "Source reference is unavailable.");
    }
    if (target.sourceVersion !== command.sourceVersion) {
      return failure(
        command,
        "failed",
        "Source changed. Refresh before trying again.",
      );
    }
    if (
      target.state !== "open" ||
      !target.capabilities.includes(command.action)
    ) {
      return failure(command, "unsupported", "Action is no longer available.");
    }
    try {
      const result = await handler.execute({ command, target });
      return {
        requestId: command.requestId,
        action: command.action,
        source: command.source,
        sourceId: command.sourceId,
        state: "confirmed",
        message: "Action confirmed.",
        sourceVersion: result.sourceVersion,
      };
    } catch {
      return failure(
        command,
        "failed",
        "The action could not be confirmed. Retry with the same request.",
      );
    }
  };

  return {
    async execute(input) {
      if (!input.requestId)
        throw new Error("Agenda action requestId is required.");
      const command = Object.freeze(copyCommand(input));
      const fingerprint = commandFingerprint(command);
      const knownFingerprint = fingerprints.get(command.requestId);
      if (knownFingerprint && knownFingerprint !== fingerprint) {
        throw new Error(
          "Agenda action requestId was reused with different content.",
        );
      }
      fingerprints.set(command.requestId, fingerprint);
      const prior = receipts.get(command.requestId);
      if (prior) return { ...prior };
      const running = inFlight.get(command.requestId);
      if (running) return { ...(await running) };
      const attempt = executeAttempt(command);
      inFlight.set(command.requestId, attempt);
      try {
        const receipt = await attempt;
        if (receipt.state !== "failed")
          receipts.set(command.requestId, receipt);
        return { ...receipt };
      } finally {
        inFlight.delete(command.requestId);
      }
    },
    getReceipt(requestId) {
      const receipt = receipts.get(requestId);
      return receipt ? { ...receipt } : null;
    },
  };
}

type ActionOperation = (
  context: AgendaActionContext,
) => Promise<AgendaActionResult>;

function callbackHandler(
  source: AgendaSource,
  operations: Partial<Record<AgendaCapability, ActionOperation>>,
): AgendaActionHandler {
  const capabilities = Object.keys(operations) as AgendaCapability[];
  return {
    source,
    capabilities,
    async execute(context) {
      const operation = operations[context.command.action];
      if (!operation) throw new Error("Unsupported action.");
      return operation(context);
    },
  };
}

export function createLocalInboxActionHandler(
  operations: Required<
    Pick<
      Record<AgendaCapability, ActionOperation>,
      "complete" | "defer" | "reschedule" | "delegate" | "discard"
    >
  >,
): AgendaActionHandler {
  return callbackHandler("inbox", operations);
}

export function createLocalRoutineActionHandler(
  operations: Required<
    Pick<Record<AgendaCapability, ActionOperation>, "complete" | "defer">
  >,
): AgendaActionHandler {
  return callbackHandler("routine", operations);
}

export function createHomeActionHandler(
  operations: Required<
    Pick<Record<AgendaCapability, ActionOperation>, "complete" | "reschedule">
  >,
): AgendaActionHandler {
  return callbackHandler("home", operations);
}

export function agendaActionTarget(
  item: AgendaItem,
  accessible = true,
): AgendaActionTarget {
  return {
    source: item.source,
    sourceId: item.sourceId,
    sourceVersion: item.sourceVersion ?? null,
    accessible,
    state: item.status === "open" ? "open" : "complete",
    capabilities: [...(item.capabilities ?? [])],
  };
}

export type MixedRecoveryStepInput = Omit<AgendaActionCommand, "requestId">;

export type MixedRecoveryStep = {
  id: string;
  command: AgendaActionCommand;
  state: "pending" | "confirmed" | "failed" | "unsupported";
  attempts: number;
  receipt: AgendaActionReceipt | null;
};

export type MixedRecoveryPlan = {
  id: string;
  fingerprint: string;
  state: "pending" | "needs-retry" | "complete";
  steps: MixedRecoveryStep[];
};

export function createMixedRecoveryPlan(
  id: string,
  inputs: MixedRecoveryStepInput[],
): MixedRecoveryPlan {
  if (!id) throw new Error("Recovery plan id is required.");
  const fingerprint = JSON.stringify(inputs);
  return {
    id,
    fingerprint,
    state: "pending",
    steps: inputs.map((input, index) => ({
      id: `${id}:step:${index + 1}`,
      command: {
        ...input,
        requestId: `${id}:step:${index + 1}`,
      },
      state: "pending",
      attempts: 0,
      receipt: null,
    })),
  };
}

export async function resumeMixedRecoveryPlan(
  plan: MixedRecoveryPlan,
  dispatcher: AgendaActionDispatcher,
): Promise<MixedRecoveryPlan> {
  const steps: MixedRecoveryStep[] = [];
  for (const step of plan.steps) {
    if (step.state === "confirmed" || step.state === "unsupported") {
      steps.push({ ...step, command: { ...step.command } });
      continue;
    }
    const receipt = await dispatcher.execute(step.command);
    steps.push({
      ...step,
      command: { ...step.command },
      state: receipt.state,
      attempts: step.attempts + 1,
      receipt,
    });
  }
  const hasRetry = steps.some(
    (step) => step.state === "pending" || step.state === "failed",
  );
  return {
    ...plan,
    state: hasRetry ? "needs-retry" : "complete",
    steps,
  };
}
