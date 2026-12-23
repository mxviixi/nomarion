import { validAgendaDate } from "./agenda";
import type { FitnessEntry, FitnessService } from "./fitness";
import type { HomeService } from "./homeTypes";
import type { NotesService } from "./notes";

export type CaptureDestination =
  | "inbox"
  | "home-task"
  | "note"
  | "fitness-plan"
  | "health-appointment"
  | "travel-item";

export type CaptureVisibility = "personal" | "household";

export type CaptureCommand = {
  requestId: string;
  title: string;
  details: string;
  destination: CaptureDestination;
  visibility: CaptureVisibility;
  date: string | null;
  time: string | null;
  timezone: string;
  estimatedMinutes: number | null;
  assigneeId: string | null;
  destinationConfirmed: boolean;
  visibilityConfirmed: boolean;
  repeat?: "none" | "daily";
};

export type CaptureReceipt = {
  requestId: string;
  destination: CaptureDestination;
  recordId: string;
  path: string;
  version: number | null;
};

export type CaptureAdapterResult = Omit<
  CaptureReceipt,
  "requestId" | "destination"
>;

export type CaptureAdapter = {
  capture(command: Readonly<CaptureCommand>): Promise<CaptureAdapterResult>;
};

export type CaptureErrorCode =
  | "INVALID_COMMAND"
  | "REQUEST_REUSED"
  | "UNSUPPORTED_DESTINATION"
  | "UNSUPPORTED_FIELDS";

export class CaptureError extends Error {
  constructor(
    readonly code: CaptureErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CaptureError";
  }
}

export type LocalCaptureService = {
  capture(command: CaptureCommand): Promise<CaptureReceipt>;
  supports(destination: CaptureDestination): boolean;
  getCommand(requestId: string): CaptureCommand | null;
  getReceipt(requestId: string): CaptureReceipt | null;
  listInbox(): CaptureCommand[];
};

export type CaptureAdapters = Partial<
  Record<CaptureDestination, CaptureAdapter>
>;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const assigneePattern = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,119}$/;
const destinations: CaptureDestination[] = [
  "inbox",
  "home-task",
  "note",
  "fitness-plan",
  "health-appointment",
  "travel-item",
];

function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function invalid(message: string): never {
  throw new CaptureError("INVALID_COMMAND", message);
}

export function validateCaptureCommand(command: CaptureCommand): void {
  if (
    !command ||
    typeof command.requestId !== "string" ||
    typeof command.title !== "string" ||
    typeof command.details !== "string" ||
    !destinations.includes(command.destination) ||
    !["personal", "household"].includes(command.visibility) ||
    (command.date !== null && typeof command.date !== "string") ||
    (command.time !== null && typeof command.time !== "string") ||
    typeof command.timezone !== "string" ||
    (command.estimatedMinutes !== null &&
      typeof command.estimatedMinutes !== "number") ||
    (command.assigneeId !== null && typeof command.assigneeId !== "string") ||
    typeof command.destinationConfirmed !== "boolean" ||
    typeof command.visibilityConfirmed !== "boolean"
  )
    invalid("Capture command fields have invalid types or values.");
  if (!uuidPattern.test(command.requestId))
    invalid("Capture requestId must be a UUID.");
  if (!command.title.trim() || command.title.trim().length > 160)
    invalid("Capture title must contain 1 to 160 characters.");
  if (command.details.length > 5000)
    invalid("Capture details must contain no more than 5,000 characters.");
  if (command.date !== null && !validAgendaDate(command.date))
    invalid("Capture date must be a valid YYYY-MM-DD date.");
  if (command.time !== null && !timePattern.test(command.time))
    invalid("Capture time must use 24-hour HH:mm format.");
  if (command.time !== null && command.date === null)
    invalid("A capture time requires a date.");
  if (!validTimezone(command.timezone))
    invalid("Capture timezone must be a valid IANA time zone.");
  if (
    command.estimatedMinutes !== null &&
    (!Number.isInteger(command.estimatedMinutes) ||
      command.estimatedMinutes < 1 ||
      command.estimatedMinutes > 1440)
  )
    invalid("Estimated minutes must be a whole number from 1 to 1,440.");
  if (command.assigneeId !== null && !assigneePattern.test(command.assigneeId))
    invalid("Assignee must be a valid local member identifier.");
  if (command.visibility === "household" && !command.visibilityConfirmed)
    invalid("Shared capture requires explicit visibility confirmation.");
  if (
    command.destination === "health-appointment" &&
    !command.destinationConfirmed
  )
    invalid("Health capture must be selected explicitly.");
  if (
    command.destination === "health-appointment" &&
    command.visibility !== "personal"
  )
    invalid("Health appointments remain personal and permission-controlled.");
  if (
    ["fitness-plan", "health-appointment", "travel-item"].includes(
      command.destination,
    ) &&
    command.date === null
  )
    invalid("This capture destination requires a date.");
  if (command.destination === "health-appointment" && command.time === null)
    invalid("Health appointments require a time.");
  if (
    command.repeat !== undefined &&
    (!(["none", "daily"] as const).includes(command.repeat) ||
      command.destination !== "home-task")
  )
    invalid("Daily repeat is supported only for Home task capture.");
}

function copyCommand(command: CaptureCommand): CaptureCommand {
  return {
    requestId: command.requestId,
    title: command.title,
    details: command.details,
    destination: command.destination,
    visibility: command.visibility,
    date: command.date,
    time: command.time,
    timezone: command.timezone,
    estimatedMinutes: command.estimatedMinutes,
    assigneeId: command.assigneeId,
    destinationConfirmed: command.destinationConfirmed,
    visibilityConfirmed: command.visibilityConfirmed,
    repeat: command.repeat,
  };
}

function copyReceipt(receipt: CaptureReceipt): CaptureReceipt {
  return { ...receipt };
}

function commandSignature(command: CaptureCommand): string {
  return JSON.stringify(copyCommand(command));
}

function unsupportedFields(message: string): never {
  throw new CaptureError("UNSUPPORTED_FIELDS", message);
}

function defaultInboxAdapter(): CaptureAdapter {
  return {
    async capture(command) {
      return {
        recordId: command.requestId,
        path: "/local/add",
        version: 1,
      };
    },
  };
}

export function createLocalCaptureService(
  adapters: CaptureAdapters = {},
): LocalCaptureService {
  const available: CaptureAdapters = {
    inbox: defaultInboxAdapter(),
    ...adapters,
  };
  const commands = new Map<string, Readonly<CaptureCommand>>();
  const signatures = new Map<string, string>();
  const receipts = new Map<string, CaptureReceipt>();
  const inFlight = new Map<string, Promise<CaptureReceipt>>();

  return {
    async capture(input) {
      validateCaptureCommand(input);
      const command = Object.freeze(copyCommand(input));
      const signature = commandSignature(command);
      const previousSignature = signatures.get(command.requestId);
      if (previousSignature && previousSignature !== signature) {
        throw new CaptureError(
          "REQUEST_REUSED",
          "This capture request was already frozen with different content.",
        );
      }
      if (!previousSignature) {
        signatures.set(command.requestId, signature);
        commands.set(command.requestId, command);
      }
      const receipt = receipts.get(command.requestId);
      if (receipt) return copyReceipt(receipt);
      const existing = inFlight.get(command.requestId);
      if (existing) return copyReceipt(await existing);
      const adapter = available[command.destination];
      if (!adapter) {
        throw new CaptureError(
          "UNSUPPORTED_DESTINATION",
          `${command.destination} capture is not available in this local preview.`,
        );
      }
      const attempt = adapter.capture(command).then((result) => {
        const saved: CaptureReceipt = {
          requestId: command.requestId,
          destination: command.destination,
          ...result,
        };
        receipts.set(command.requestId, saved);
        return saved;
      });
      inFlight.set(command.requestId, attempt);
      try {
        return copyReceipt(await attempt);
      } finally {
        inFlight.delete(command.requestId);
      }
    },
    supports(destination) {
      return Boolean(available[destination]);
    },
    getCommand(requestId) {
      const command = commands.get(requestId);
      return command ? copyCommand(command) : null;
    },
    getReceipt(requestId) {
      const receipt = receipts.get(requestId);
      return receipt ? copyReceipt(receipt) : null;
    },
    listInbox() {
      return [...commands.values()]
        .filter(
          (command) =>
            command.destination === "inbox" && receipts.has(command.requestId),
        )
        .map(copyCommand);
    },
  };
}

export function createHomeTaskCaptureAdapter(options: {
  service: HomeService;
  householdId: string;
}): CaptureAdapter {
  return {
    async capture(command) {
      if (command.destination !== "home-task")
        unsupportedFields("This adapter only accepts Home tasks.");
      if (command.visibility !== "household")
        unsupportedFields(
          "Home preview tasks are household records and cannot be private.",
        );
      if (command.time !== null || command.estimatedMinutes !== null)
        unsupportedFields(
          "Home preview tasks support a date, but not a time or estimate.",
        );
      const result = await options.service.mutate(
        options.householdId,
        command.requestId,
        "plan_save",
        {
          kind: "maintenance",
          title: command.title.trim(),
          item_id: "",
          location: "",
          instructions: command.details,
          assignee: command.assigneeId ?? "",
          repeat_unit: command.repeat === "daily" ? "days" : "none",
          repeat_every: 1,
          repeat_mode: "completion",
          due_date: command.date ?? "",
          quantity: 1,
          supplies: [],
        },
      );
      return {
        recordId: result.id ?? command.requestId,
        path: result.id
          ? `/local/home/maintenance/${result.id}`
          : "/local/home/schedule",
        version: null,
      };
    },
  };
}

export function createNoteCaptureAdapter(options: {
  service: NotesService;
  householdId: string;
}): CaptureAdapter {
  return {
    async capture(command) {
      if (command.destination !== "note")
        unsupportedFields("This adapter only accepts Notes captures.");
      if (command.visibility !== "household")
        unsupportedFields(
          "Notes preview records are household records and cannot be private.",
        );
      if (
        command.date !== null ||
        command.time !== null ||
        command.estimatedMinutes !== null ||
        command.assigneeId !== null
      )
        unsupportedFields(
          "Notes preview does not support scheduling, estimates, or assignment.",
        );
      const body = command.details.trim()
        ? `${command.title.trim()}\n\n${command.details}`
        : command.title.trim();
      const note = await options.service.create(
        options.householdId,
        command.requestId,
        crypto.randomUUID(),
        body,
      );
      return {
        recordId: note.id,
        path: `/local/notes/${note.id}`,
        version: note.revision,
      };
    },
  };
}

export function createFitnessPlanCaptureAdapter(options: {
  service: FitnessService;
  householdId: string;
}): CaptureAdapter {
  return {
    async capture(command) {
      if (command.destination !== "fitness-plan")
        unsupportedFields("This adapter only accepts Fitness plans.");
      if (command.visibility !== "personal")
        unsupportedFields("Fitness preview plans are private to one person.");
      if (command.time !== null || command.assigneeId !== null)
        unsupportedFields(
          "Fitness preview plans do not support a time or assignee.",
        );
      const entry: FitnessEntry = {
        id: command.requestId,
        version: 0,
        kind: "plan",
        title: command.title.trim(),
        date: command.date!,
        minutes: command.estimatedMinutes ?? 30,
        details: command.details,
        target: 0,
        current: 0,
        unit: "workouts",
        source_plan: null,
      };
      const saved = await options.service.save(options.householdId, entry);
      return {
        recordId: saved.id,
        path: "/local/fitness",
        version: saved.version,
      };
    },
  };
}
