import {
  CaptureError,
  createFitnessPlanCaptureAdapter,
  createHomeTaskCaptureAdapter,
  createLocalCaptureService,
  type CaptureAdapter,
  type LocalCaptureService,
} from "./capture";
import type { FitnessService } from "./fitness";
import type { HomeService } from "./homeTypes";
import type { LifePlanningContext, LifePlanningService } from "./lifePlanning";
import type { NotesService } from "./notes";

function unsupported(message: string): never {
  throw new CaptureError("UNSUPPORTED_FIELDS", message);
}

export function createLifeInboxCaptureAdapter(options: {
  service: LifePlanningService;
  context: LifePlanningContext;
}): CaptureAdapter {
  return {
    async capture(command) {
      if (command.destination !== "inbox")
        unsupported("This adapter only accepts Inbox captures.");
      if (command.visibility !== "personal")
        unsupported("Inbox capture is private in this release.");
      if (command.assigneeId !== null)
        unsupported("Personal Inbox capture does not support an assignee.");
      const item = await options.service.saveInbox(
        options.context,
        command.requestId,
        {
          id: command.requestId,
          version: 0,
          title: command.title.trim(),
          details: command.details,
          visibility: "personal",
          visibilityConfirmed: false,
          date: command.date,
          time: command.time,
          timezone: command.timezone,
          estimatedMinutes: command.estimatedMinutes,
          assigneeId: null,
        },
      );
      return { recordId: item.id, path: "/add", version: item.version };
    },
  };
}

function connectedHomeAdapter(options: {
  service: HomeService;
  householdId: string;
}): CaptureAdapter {
  const adapter = createHomeTaskCaptureAdapter(options);
  return {
    async capture(command) {
      const result = await adapter.capture(command);
      return {
        ...result,
        path: result.recordId
          ? `/apps/home/maintenance/${result.recordId}`
          : "/apps/home/schedule",
      };
    },
  };
}

function connectedNotesAdapter(options: {
  service: NotesService;
  householdId: string;
}): CaptureAdapter {
  return {
    async capture(command) {
      if (command.destination !== "note")
        unsupported("This adapter only accepts Notes captures.");
      if (command.visibility !== "household")
        unsupported("Notes are shared with the current household.");
      if (
        command.date !== null ||
        command.time !== null ||
        command.estimatedMinutes !== null ||
        command.assigneeId !== null
      )
        unsupported(
          "Notes do not support scheduling, estimates, or assignment.",
        );
      const body = command.details.trim()
        ? `${command.title.trim()}\n\n${command.details}`
        : command.title.trim();
      // Both identifiers are frozen by the capture request. This is important
      // because create_household_note validates exact retries server-side.
      const note = await options.service.create(
        options.householdId,
        command.requestId,
        command.requestId,
        body,
      );
      return {
        recordId: note.id,
        path: `/notes/${note.id}`,
        version: note.revision,
      };
    },
  };
}

function connectedFitnessAdapter(options: {
  service: FitnessService;
  householdId: string;
}): CaptureAdapter {
  const adapter = createFitnessPlanCaptureAdapter(options);
  return {
    async capture(command) {
      const result = await adapter.capture(command);
      return { ...result, path: "/apps/fitness" };
    },
  };
}

export function createConnectedCaptureService(options: {
  life: LifePlanningService;
  home: HomeService;
  notes: NotesService;
  fitness: FitnessService;
  context: LifePlanningContext;
}): LocalCaptureService {
  return createLocalCaptureService({
    inbox: createLifeInboxCaptureAdapter({
      service: options.life,
      context: options.context,
    }),
    "home-task": connectedHomeAdapter({
      service: options.home,
      householdId: options.context.householdId,
    }),
    note: connectedNotesAdapter({
      service: options.notes,
      householdId: options.context.householdId,
    }),
    "fitness-plan": connectedFitnessAdapter({
      service: options.fitness,
      householdId: options.context.householdId,
    }),
  });
}
