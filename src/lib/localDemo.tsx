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
import { createHomePreview } from "./homePreview";
import {
  createNotesPreviewService,
  previewHousehold,
  previewUser,
} from "./notesPreview";
import type { HomeData } from "./homeTypes";
import { clearNoteDrafts, type Note } from "./notes";
import { homeToday } from "./homeSchedule";
import { createTravelPreview } from "./travelPreview";
import type { Trip } from "./travel";
import { travelAgendaItems, type AgendaSource } from "./agenda";
import {
  createAgendaActionDispatcher,
  createHomeActionHandler,
  createLocalInboxActionHandler,
  createLocalRoutineActionHandler,
  createMixedRecoveryPlan,
  resumeMixedRecoveryPlan,
  type MixedRecoveryPlan,
} from "./agendaActions";
import {
  createHomeTaskCaptureAdapter,
  createLocalCaptureService,
  type CaptureCommand,
  type CaptureReceipt,
} from "./capture";
import {
  type DailyCapacity,
  type PlanningSourceReference,
  type RecoveryAction,
  type RoutineTemplate,
} from "./dailyPlanning";
import {
  createLocalPlanningService,
  parseLocalRoutinePersistence,
  type LocalPlanningSnapshot,
} from "./localPlanning";

export const localDemoHousehold = {
  id: previewHousehold,
  name: "Maple household",
  userId: previewUser,
  members: [
    { id: "alex", name: "Alex" },
    { id: "sam", name: "Sam" },
  ],
} as const;

const noAgendaSourceFailures: ReadonlyArray<AgendaSource> = [];

export type LocalDemoTask = {
  id: string;
  planId: string;
  version: number;
  title: string;
  dueDate: string | null;
};

export type LocalDemoInboxItem = {
  id: string;
  version: number;
  title: string;
  dueDate: string | null;
  time: string | null;
  timezone: string;
  visibility: "personal" | "household";
  ownerId: string;
  assigneeId: string | null;
  estimatedMinutes: number | null;
  state: "open" | "waiting" | "complete" | "discarded";
};

export type LocalDemoSupply = {
  id: string;
  name: string;
  balance: number;
  minimum: number;
  unit: string;
};

export type LocalDemoNote = {
  id: string;
  title: string;
  openItems: number;
  checklistItems: number;
};

type DemoServices = {
  travel: ReturnType<typeof createTravelPreview>;
  home: ReturnType<typeof createHomePreview>;
  notes: ReturnType<typeof createNotesPreviewService>;
};

export type LocalDemoValue = {
  accountName: string;
  householdName: string;
  householdMode: "solo" | "shared";
  setHouseholdMode(mode: "solo" | "shared"): void;
  lowStimulation: boolean;
  setLowStimulation(enabled: boolean): void;
  householdId: string;
  userId: string;
  members: ReadonlyArray<{ id: string; name: string }>;
  home: DemoServices["home"];
  notes: DemoServices["notes"];
  travel: DemoServices["travel"];
  dueTasks: LocalDemoTask[];
  lowStock: LocalDemoSupply[];
  pinnedNotes: LocalDemoNote[];
  inboxItems: LocalDemoInboxItem[];
  travelTrips: Trip[];
  travelAgendaState: "loading" | "loaded" | "failed";
  travelAgendaMessage: string;
  agendaSourceFailures: ReadonlyArray<AgendaSource>;
  hasContent: boolean;
  ready: boolean;
  today: string;
  timezone: string;
  planning: Readonly<LocalPlanningSnapshot>;
  planningReferences: PlanningSourceReference[];
  mixedRecoveryPlan: MixedRecoveryPlan | null;
  capture(command: CaptureCommand): Promise<CaptureReceipt>;
  scheduleInbox(id: string, dueDate: string): void;
  completeInbox(id: string): void;
  discardInbox(id: string): void;
  rescheduleTask(
    taskId: string,
    dueDate: string,
    requestId?: string,
  ): Promise<void>;
  removeTask(taskId: string): Promise<void>;
  setDailyCapacity(capacity: DailyCapacity, requestId?: string): void;
  createRoutine(title: string, stepTitles: string[], requestId?: string): void;
  editRoutine(
    routineId: string,
    title: string,
    stepTitles: string[],
    requestId?: string,
  ): void;
  archiveRoutine(routineId: string, requestId?: string): void;
  completeRoutineStep(runId: string, stepId: string, requestId?: string): void;
  updateRoutineRun(
    runId: string,
    action: "defer" | "complete",
    requestId?: string,
  ): void;
  scheduleReminder(sourceKey: string, requestId?: string, dueAt?: string): void;
  snoozeReminder(
    reminderId: string,
    minutes: number,
    requestId?: string,
    dueAt?: string,
  ): void;
  clearReminder(reminderId: string, requestId?: string): void;
  recoverPlanning(
    sourceKeys: string[],
    action: RecoveryAction,
    requestId?: string,
  ): void;
  startMixedRecovery(
    sourceKeys: string[],
    failSource?: "home" | "inbox" | "routine",
  ): Promise<void>;
  resumeMixedRecovery(): Promise<void>;
  failNextHomeMutation(): void;
  simulateAgendaFailure(source: AgendaSource): void;
  simulateAccountSwitch(): void;
  simulateHouseholdSwitch(): void;
  simulateContextSwitch(): void;
  reset(): void;
};

const LocalDemoContext = createContext<LocalDemoValue | null>(null);

function createServices(): DemoServices {
  return {
    travel: createTravelPreview(),
    home: createHomePreview(),
    notes: createNotesPreviewService(),
  };
}

const routineSessionKey = "nomarion-fictional-routines:v1";

function readPersistedRoutines() {
  try {
    const stored = sessionStorage.getItem(routineSessionKey);
    if (stored && stored.length > 50_000) return undefined;
    return stored
      ? parseLocalRoutinePersistence(JSON.parse(stored))
      : undefined;
  } catch {
    return undefined;
  }
}

function persistRoutines(snapshot: Readonly<LocalPlanningSnapshot>) {
  try {
    sessionStorage.setItem(
      routineSessionKey,
      JSON.stringify({
        version: 1,
        routineTemplates: snapshot.routineTemplates,
        routineRuns: snapshot.routineRuns,
      }),
    );
  } catch {
    // The fictional demo remains usable when session storage is unavailable.
  }
}

function clearPersistedRoutines() {
  try {
    sessionStorage.removeItem(routineSessionKey);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

function createPlanningService(restore = true) {
  return createLocalPlanningService({
    clock: () => new Date(),
    timezone: "America/Chicago",
    initialCapacity: { maxItems: 3, maxMinutes: 90 },
    initialRoutines: restore
      ? (readPersistedRoutines() ?? undefined)
      : undefined,
  });
}

function nextDate(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function taskSummary(data: HomeData): LocalDemoTask[] {
  return data.occurrences
    .filter((occurrence) => {
      const plan = data.plans.find((item) => item.id === occurrence.plan_id);
      return (
        occurrence.status === "open" &&
        plan &&
        !plan.archived_at &&
        !plan.paused
      );
    })
    .map((occurrence): LocalDemoTask => ({
      id: occurrence.id,
      planId: occurrence.plan_id,
      version: occurrence.version,
      title:
        data.plans.find((plan) => plan.id === occurrence.plan_id)?.title ??
        "Household task",
      dueDate: occurrence.due_date,
    }))
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}

function supplySummary(data: HomeData): LocalDemoSupply[] {
  return data.items
    .filter(
      (item) =>
        item.kind === "supply" &&
        !item.archived_at &&
        Number(item.balance) <= Number(item.minimum),
    )
    .map((item) => ({
      id: item.id,
      name: item.name,
      balance: Number(item.balance),
      minimum: Number(item.minimum),
      unit: item.unit,
    }));
}

function noteSummary(notes: Note[]): LocalDemoNote[] {
  return notes
    .filter((note) => Boolean(note.pinned_at))
    .map((note) => ({
      id: note.id,
      title: note.title || "Untitled note",
      openItems: note.blocks.filter(
        (block) => block.kind === "check" && !block.checked,
      ).length,
      checklistItems: note.blocks.filter((block) => block.kind === "check")
        .length,
    }));
}

export function LocalDemoProvider({
  children,
  agendaSourceFailures: initialAgendaSourceFailures = noAgendaSourceFailures,
}: {
  children: ReactNode;
  agendaSourceFailures?: ReadonlyArray<AgendaSource>;
}) {
  const [services, setServices] = useState(createServices);
  const [planningService, setPlanningService] = useState(createPlanningService);
  const [planning, setPlanning] = useState<Readonly<LocalPlanningSnapshot>>(
    () => planningService.getSnapshot(),
  );
  const [householdMode, setHouseholdMode] = useState<"solo" | "shared">(
    "shared",
  );
  const [accountContext, setAccountContext] = useState<"alex" | "jordan">(
    "alex",
  );
  const [householdContext, setHouseholdContext] = useState<"maple" | "cedar">(
    "maple",
  );
  const [contextLoading, setContextLoading] = useState(false);
  const contextGeneration = useRef(0);
  const contextTimer = useRef<number | null>(null);
  const [lowStimulation, setLowStimulation] = useState(false);
  const [agendaSourceFailures, setAgendaSourceFailures] = useState<
    ReadonlyArray<AgendaSource>
  >(initialAgendaSourceFailures);
  const [dueTasks, setDueTasks] = useState<LocalDemoTask[]>([]);
  const [lowStock, setLowStock] = useState<LocalDemoSupply[]>([]);
  const [pinnedNotes, setPinnedNotes] = useState<LocalDemoNote[]>([]);
  const [hasHomeContent, setHasHomeContent] = useState(false);
  const [hasNotesContent, setHasNotesContent] = useState(false);
  const [homeReady, setHomeReady] = useState(false);
  const [notesReady, setNotesReady] = useState(false);
  const [travelTrips, setTravelTrips] = useState<Trip[]>([]);
  const [travelAgendaState, setTravelAgendaState] = useState<
    "loading" | "loaded" | "failed"
  >("loading");
  const [travelAgendaMessage, setTravelAgendaMessage] = useState("");
  const [inboxRevision, setInboxRevision] = useState(0);
  const [inboxDates, setInboxDates] = useState<Record<string, string>>({});
  const [inboxVersions, setInboxVersions] = useState<Record<string, number>>(
    {},
  );
  const [inboxStates, setInboxStates] = useState<
    Record<string, LocalDemoInboxItem["state"]>
  >({});
  const [mixedRecoveryPlan, setMixedRecoveryPlan] =
    useState<MixedRecoveryPlan | null>(null);
  const injectedRecoveryFailures = useRef(new Set<string>());
  const mixedMutationIds = useRef(
    new Map<string, ReturnType<typeof crypto.randomUUID>>(),
  );
  const [timezone, setTimezone] = useState("America/Chicago");
  const [now, setNow] = useState(() => new Date());
  const today = homeToday(timezone, now);
  const captureService = useMemo(
    () =>
      createLocalCaptureService({
        "home-task": createHomeTaskCaptureAdapter({
          service: services.home.service,
          householdId: "preview",
        }),
      }),
    [services],
  );
  const inboxItems = useMemo(
    () =>
      captureService.listInbox().map((item) => ({
        id: item.requestId,
        version: inboxVersions[item.requestId] ?? 1,
        title: item.title,
        dueDate: inboxDates[item.requestId] ?? item.date,
        time: item.time,
        timezone: item.timezone,
        visibility: item.visibility,
        ownerId: accountContext,
        assigneeId: item.assigneeId,
        estimatedMinutes: item.estimatedMinutes,
        state: inboxStates[item.requestId] ?? "open",
      })),
    [
      accountContext,
      captureService,
      inboxDates,
      inboxRevision,
      inboxStates,
      inboxVersions,
    ],
  );
  const ready =
    !contextLoading &&
    homeReady &&
    notesReady &&
    travelAgendaState !== "loading";
  const routineRunsKey = JSON.stringify(planning.routineRuns);

  const planningReferences = useMemo<PlanningSourceReference[]>(
    () => [
      ...dueTasks.map((task) => ({
        key: `home:${task.id}`,
        source: "home" as const,
        sourceId: task.id,
        sourceVersion: task.version,
        accessible: !agendaSourceFailures.includes("home"),
        state: "open" as const,
        allowedRecoveryActions: [
          "keep-today",
          "reschedule",
          "waiting",
          "discard",
        ] satisfies RecoveryAction[],
      })),
      {
        key: "demo-workout",
        source: "fitness" as const,
        sourceId: "demo-workout",
        sourceVersion: null,
        accessible: !agendaSourceFailures.includes("fitness"),
        state: "open" as const,
        allowedRecoveryActions: [
          "keep-today",
          "waiting",
        ] satisfies RecoveryAction[],
      },
      {
        key: "demo-physical",
        source: "health" as const,
        sourceId: "demo-physical",
        sourceVersion: null,
        accessible: !agendaSourceFailures.includes("health"),
        state: "open" as const,
        allowedRecoveryActions: [
          "keep-today",
          "waiting",
        ] satisfies RecoveryAction[],
      },
      ...travelAgendaItems(travelTrips, {
        userId: "alex",
        householdLabel: localDemoHousehold.name,
      }).map((item) => ({
        key: item.id,
        source: item.source,
        sourceId: item.sourceId,
        sourceVersion: null,
        accessible:
          travelAgendaState === "loaded" &&
          !agendaSourceFailures.includes("travel"),
        state: "open" as const,
        allowedRecoveryActions: [
          "keep-today",
          "waiting",
        ] satisfies RecoveryAction[],
      })),
      ...inboxItems.map((item) => ({
        key: `inbox:${item.id}`,
        source: "inbox" as const,
        sourceId: item.id,
        sourceVersion: item.version,
        accessible: !agendaSourceFailures.includes("inbox"),
        state:
          item.state === "complete"
            ? ("complete" as const)
            : item.state === "discarded"
              ? ("discarded" as const)
              : ("open" as const),
        allowedRecoveryActions: [
          "keep-today",
          "reschedule",
          "waiting",
          "discard",
        ] satisfies RecoveryAction[],
      })),
      ...Object.values(planning.routineRuns).map((run) => ({
        key: `routine:${run.id}`,
        source: "routine" as const,
        sourceId: run.id,
        sourceVersion: run.routineVersion,
        accessible: !agendaSourceFailures.includes("routine"),
        state:
          run.state === "complete" ? ("complete" as const) : ("open" as const),
        allowedRecoveryActions: [
          "keep-today",
          "waiting",
        ] satisfies RecoveryAction[],
      })),
    ],
    [
      agendaSourceFailures,
      dueTasks,
      inboxItems,
      routineRunsKey,
      travelAgendaState,
      travelTrips,
    ],
  );

  useEffect(() => {
    setPlanning(planningService.getSnapshot());
    return planningService.subscribe((snapshot) => {
      setPlanning(snapshot);
      persistRoutines(snapshot);
    });
  }, [planningService]);

  useEffect(
    () => () => {
      if (contextTimer.current !== null) {
        window.clearTimeout(contextTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    setPlanning(planningService.refresh(planningReferences));
  }, [now, planningReferences, planningService]);

  useEffect(() => {
    const update = () => setNow(new Date());
    const interval = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  useEffect(() => {
    let current = true;
    const refreshHome = async () => {
      const data = await services.home.service.load("preview");
      if (!current) return;
      setDueTasks(taskSummary(data));
      setLowStock(supplySummary(data));
      setHasHomeContent(
        Boolean(data.items.length || data.plans.length || data.events.length),
      );
      setTimezone(data.settings?.timezone ?? "America/Chicago");
      setHomeReady(true);
    };
    const refreshNotes = async () => {
      const notes = await services.notes.service.list(
        previewHousehold,
        "",
        false,
      );
      if (current) {
        setPinnedNotes(noteSummary(notes));
        setHasNotesContent(notes.length > 0);
        setNotesReady(true);
      }
    };
    const refreshTravel = async () => {
      if (agendaSourceFailures.includes("travel")) {
        if (current) {
          setTravelTrips([]);
          setTravelAgendaState("failed");
          setTravelAgendaMessage("Travel could not be included right now.");
        }
        return;
      }
      try {
        const trips = await services.travel.service.list(previewHousehold);
        if (current) {
          setTravelTrips(trips);
          setTravelAgendaState("loaded");
          setTravelAgendaMessage("");
        }
      } catch {
        if (current) {
          setTravelTrips([]);
          setTravelAgendaState("failed");
          setTravelAgendaMessage("Travel could not be included right now.");
        }
      }
    };
    void refreshHome();
    void refreshNotes();
    void refreshTravel();
    const stopHome = services.home.service.subscribe("preview", () => {
      void refreshHome();
    });
    const stopNotes = services.notes.service.subscribe(previewHousehold, () => {
      void refreshNotes();
    });
    return () => {
      current = false;
      stopHome();
      stopNotes();
    };
  }, [agendaSourceFailures, services]);

  const capture = useCallback(
    async (command: CaptureCommand) => {
      const receipt = await captureService.capture(command);
      setInboxRevision((value) => value + 1);
      return receipt;
    },
    [captureService],
  );

  const scheduleInbox = useCallback((id: string, dueDate: string) => {
    setInboxDates((current) => ({ ...current, [id]: dueDate }));
    setInboxVersions((current) => ({
      ...current,
      [id]: (current[id] ?? 1) + 1,
    }));
  }, []);

  const discardInbox = useCallback((id: string) => {
    setInboxStates((current) => ({ ...current, [id]: "discarded" }));
    setInboxVersions((current) => ({
      ...current,
      [id]: (current[id] ?? 1) + 1,
    }));
  }, []);

  const completeInbox = useCallback((id: string) => {
    setInboxStates((current) => ({ ...current, [id]: "complete" }));
    setInboxVersions((current) => ({
      ...current,
      [id]: (current[id] ?? 1) + 1,
    }));
  }, []);

  const rescheduleTask = useCallback(
    async (
      taskId: string,
      dueDate: string,
      requestId = crypto.randomUUID(),
    ) => {
      const data = await services.home.service.load("preview");
      const occurrence = data.occurrences.find((item) => item.id === taskId);
      const plan = data.plans.find((item) => item.id === occurrence?.plan_id);
      if (!occurrence || !plan)
        throw new Error("This task is no longer available.");
      await services.home.service.mutate("preview", requestId, "reschedule", {
        id: plan.id,
        version: plan.version,
        occurrence_version: occurrence.version,
        due_date: dueDate,
      });
    },
    [services],
  );

  const removeTask = useCallback(
    async (taskId: string) => {
      const data = await services.home.service.load("preview");
      const occurrence = data.occurrences.find((item) => item.id === taskId);
      const plan = data.plans.find((item) => item.id === occurrence?.plan_id);
      if (!plan) throw new Error("This task is no longer available.");
      await services.home.service.mutate(
        "preview",
        crypto.randomUUID(),
        "plan_state",
        {
          id: plan.id,
          version: plan.version,
          paused: false,
          archived: true,
        },
      );
    },
    [services],
  );

  const setDailyCapacity = useCallback(
    (capacity: DailyCapacity, requestId = crypto.randomUUID()) => {
      planningService.setCapacity({ requestId, capacity });
    },
    [planningService],
  );

  const createRoutine = useCallback(
    (title: string, stepTitles: string[], requestId = crypto.randomUUID()) => {
      const id = `local-routine:${requestId}`;
      const template: RoutineTemplate = {
        id,
        version: 1,
        title,
        timezone,
        visibility: "personal",
        estimatedMinutes: Math.max(5, stepTitles.length * 5),
        recurrence: { kind: "daily" },
        steps: stepTitles.map((step, index) => ({
          id: `${id}:step:${index + 1}`,
          title: step,
        })),
        archived: false,
      };
      planningService.saveRoutine({
        requestId,
        template,
      });
      setPlanning(planningService.refresh(planningReferences));
    },
    [planningReferences, planningService, timezone],
  );

  const editRoutine = useCallback(
    (
      routineId: string,
      title: string,
      stepTitles: string[],
      requestId = crypto.randomUUID(),
    ) => {
      const current = planningService.getSnapshot().routineTemplates[routineId];
      if (!current) throw new Error("Routine template is no longer available.");
      planningService.saveRoutine({
        requestId,
        template: {
          ...current,
          version: current.version + 1,
          title,
          steps: stepTitles.map((step, index) => ({
            id: `${routineId}:v${current.version + 1}:step:${index + 1}`,
            title: step,
          })),
        },
      });
      setPlanning(planningService.refresh(planningReferences));
    },
    [planningReferences, planningService],
  );

  const archiveRoutine = useCallback(
    (routineId: string, requestId = crypto.randomUUID()) => {
      const current = planningService.getSnapshot().routineTemplates[routineId];
      if (!current) throw new Error("Routine template is no longer available.");
      planningService.saveRoutine({
        requestId,
        template: {
          ...current,
          version: current.version + 1,
          archived: true,
        },
      });
      setPlanning(planningService.refresh(planningReferences));
    },
    [planningReferences, planningService],
  );

  const completeRoutineStep = useCallback(
    (runId: string, stepId: string, requestId = crypto.randomUUID()) => {
      planningService.applyRoutine({
        requestId,
        action: "complete-step",
        runId,
        stepId,
      });
    },
    [planningService],
  );

  const updateRoutineRun = useCallback(
    (
      runId: string,
      action: "defer" | "complete",
      requestId = crypto.randomUUID(),
    ) => {
      planningService.applyRoutine({ requestId, action, runId });
    },
    [planningService],
  );

  const scheduleReminder = useCallback(
    (
      sourceKey: string,
      requestId = crypto.randomUUID(),
      dueAt = new Date().toISOString(),
    ) => {
      planningService.applyReminder(planningReferences, {
        requestId,
        action: "schedule",
        reminderId: `local-reminder:${sourceKey}`,
        sourceKey,
        dueAt,
        timezone,
      });
      setPlanning(planningService.refresh(planningReferences));
    },
    [planningReferences, planningService, timezone],
  );

  const snoozeReminder = useCallback(
    (
      reminderId: string,
      minutes: number,
      requestId = crypto.randomUUID(),
      dueAt = new Date(Date.now() + minutes * 60_000).toISOString(),
    ) => {
      planningService.applyReminder(planningReferences, {
        requestId,
        action: "snooze",
        reminderId,
        dueAt,
        timezone,
      });
    },
    [planningReferences, planningService, timezone],
  );

  const clearReminder = useCallback(
    (reminderId: string, requestId = crypto.randomUUID()) => {
      planningService.applyReminder(planningReferences, {
        requestId,
        action: "clear",
        reminderId,
      });
    },
    [planningReferences, planningService],
  );

  const recoverPlanning = useCallback(
    (
      sourceKeys: string[],
      action: RecoveryAction,
      requestId = crypto.randomUUID(),
    ) => {
      planningService.applyRecovery(planningReferences, {
        requestId,
        action,
        sourceKeys,
        today,
      });
    },
    [planningReferences, planningService, today],
  );

  const executeMixedRecovery = useCallback(
    async (
      plan: MixedRecoveryPlan,
      failSource?: "home" | "inbox" | "routine",
    ) => {
      const maybeFail = (source: "home" | "inbox" | "routine", id: string) => {
        if (
          source === failSource &&
          !injectedRecoveryFailures.current.has(id)
        ) {
          injectedRecoveryFailures.current.add(id);
          throw new Error("Fictional one-time source failure.");
        }
      };
      const mutationId = (stepId: string) => {
        const existing = mixedMutationIds.current.get(stepId);
        if (existing) return existing;
        const created = crypto.randomUUID();
        mixedMutationIds.current.set(stepId, created);
        return created;
      };
      const dispatcher = createAgendaActionDispatcher({
        resolveTarget: async (command) => {
          const reference = planningReferences.find(
            (item) =>
              item.source === command.source &&
              item.sourceId === command.sourceId,
          );
          if (!reference) return null;
          return {
            source: reference.source,
            sourceId: reference.sourceId,
            sourceVersion: reference.sourceVersion,
            accessible: reference.accessible,
            state:
              reference.state === "open"
                ? "open"
                : reference.state === "complete"
                  ? "complete"
                  : "discarded",
            capabilities:
              reference.source === "home"
                ? ["complete", "reschedule"]
                : reference.source === "inbox"
                  ? ["complete", "defer", "reschedule", "delegate", "discard"]
                  : reference.source === "routine"
                    ? ["complete", "defer"]
                    : [],
          };
        },
        handlers: [
          createHomeActionHandler({
            complete: async () => {
              throw new Error("Home completion is not part of recovery.");
            },
            reschedule: async ({ command }) => {
              maybeFail("home", command.requestId);
              await rescheduleTask(
                command.sourceId,
                command.date ?? nextDate(today),
                mutationId(command.requestId),
              );
              return { sourceVersion: (command.sourceVersion ?? 0) + 1 };
            },
          }),
          createLocalInboxActionHandler({
            complete: async ({ command }) => {
              maybeFail("inbox", command.requestId);
              setInboxStates((current) => ({
                ...current,
                [command.sourceId]: "complete",
              }));
              return { sourceVersion: (command.sourceVersion ?? 0) + 1 };
            },
            defer: async ({ command }) => {
              maybeFail("inbox", command.requestId);
              setInboxStates((current) => ({
                ...current,
                [command.sourceId]: "waiting",
              }));
              return { sourceVersion: (command.sourceVersion ?? 0) + 1 };
            },
            reschedule: async ({ command }) => {
              maybeFail("inbox", command.requestId);
              scheduleInbox(command.sourceId, command.date ?? nextDate(today));
              return { sourceVersion: (command.sourceVersion ?? 0) + 1 };
            },
            delegate: async () => {
              throw new Error("Local Inbox delegation is not implemented.");
            },
            discard: async ({ command }) => {
              maybeFail("inbox", command.requestId);
              discardInbox(command.sourceId);
              return { sourceVersion: (command.sourceVersion ?? 0) + 1 };
            },
          }),
          createLocalRoutineActionHandler({
            complete: async ({ command }) => {
              maybeFail("routine", command.requestId);
              updateRoutineRun(
                command.sourceId,
                "complete",
                mutationId(command.requestId),
              );
              return { sourceVersion: command.sourceVersion };
            },
            defer: async ({ command }) => {
              maybeFail("routine", command.requestId);
              updateRoutineRun(
                command.sourceId,
                "defer",
                mutationId(command.requestId),
              );
              return { sourceVersion: command.sourceVersion };
            },
          }),
        ],
      });
      const result = await resumeMixedRecoveryPlan(plan, dispatcher);
      setMixedRecoveryPlan(result);
    },
    [
      discardInbox,
      planningReferences,
      rescheduleTask,
      scheduleInbox,
      today,
      updateRoutineRun,
    ],
  );

  const startMixedRecovery = useCallback(
    async (sourceKeys: string[], failSource?: "home" | "inbox" | "routine") => {
      const selected = sourceKeys.flatMap((key) => {
        const reference = planningReferences.find((item) => item.key === key);
        return reference ? [reference] : [];
      });
      const inputs = selected.map((reference) => ({
        action:
          reference.source === "home"
            ? ("reschedule" as const)
            : ("defer" as const),
        source: reference.source,
        sourceId: reference.sourceId,
        sourceVersion: reference.sourceVersion,
        ...(reference.source === "home" ? { date: nextDate(today) } : {}),
      }));
      const plan = createMixedRecoveryPlan(
        `local-recovery:${crypto.randomUUID()}`,
        inputs,
      );
      setMixedRecoveryPlan(plan);
      await executeMixedRecovery(plan, failSource);
    },
    [executeMixedRecovery, planningReferences, today],
  );

  const resumeMixedRecovery = useCallback(async () => {
    if (!mixedRecoveryPlan) return;
    await executeMixedRecovery(mixedRecoveryPlan);
  }, [executeMixedRecovery, mixedRecoveryPlan]);

  const failNextHomeMutation = useCallback(() => {
    services.home.loseNextResponse();
  }, [services]);

  const simulateAgendaFailure = useCallback((source: AgendaSource) => {
    setAgendaSourceFailures((current) =>
      current.includes(source) ? current : [...current, source],
    );
  }, []);

  const reset = useCallback(() => {
    contextGeneration.current += 1;
    if (contextTimer.current !== null) {
      window.clearTimeout(contextTimer.current);
      contextTimer.current = null;
    }
    setContextLoading(false);
    clearPersistedRoutines();
    clearNoteDrafts(previewUser, previewHousehold);
    setHomeReady(false);
    setNotesReady(false);
    setTravelTrips([]);
    setTravelAgendaState("loading");
    setTravelAgendaMessage("");
    setInboxRevision(0);
    setInboxDates({});
    setInboxStates({});
    setInboxVersions({});
    setMixedRecoveryPlan(null);
    injectedRecoveryFailures.current.clear();
    mixedMutationIds.current.clear();
    setDueTasks([]);
    setLowStock([]);
    setPinnedNotes([]);
    setHasHomeContent(false);
    setHasNotesContent(false);
    setAgendaSourceFailures(initialAgendaSourceFailures);
    setServices(createServices());
    const nextPlanning = createPlanningService(false);
    setPlanningService(nextPlanning);
    setPlanning(nextPlanning.getSnapshot());
  }, [initialAgendaSourceFailures]);

  const switchContext = useCallback(
    (kind: "account" | "household") => {
      reset();
      const generation = ++contextGeneration.current;
      setContextLoading(true);
      if (kind === "account") {
        setAccountContext((current) =>
          current === "alex" ? "jordan" : "alex",
        );
      } else {
        setHouseholdContext((current) =>
          current === "maple" ? "cedar" : "maple",
        );
      }
      contextTimer.current = window.setTimeout(() => {
        if (contextGeneration.current !== generation) return;
        setContextLoading(false);
        contextTimer.current = null;
      }, 250);
    },
    [reset],
  );

  const simulateAccountSwitch = useCallback(() => {
    switchContext("account");
  }, [switchContext]);

  const simulateHouseholdSwitch = useCallback(() => {
    switchContext("household");
  }, [switchContext]);

  const simulateContextSwitch = useCallback(() => {
    simulateHouseholdSwitch();
  }, [simulateHouseholdSwitch]);

  const value = useMemo<LocalDemoValue>(
    () => ({
      accountName: accountContext === "alex" ? "Alex" : "Jordan",
      householdName:
        householdContext === "cedar"
          ? "Cedar household"
          : householdMode === "shared"
            ? localDemoHousehold.name
            : "Alex’s household",
      householdMode,
      setHouseholdMode,
      lowStimulation,
      setLowStimulation,
      householdId:
        householdContext === "maple"
          ? localDemoHousehold.id
          : "preview-household-cedar",
      userId: accountContext,
      members: localDemoHousehold.members,
      home: services.home,
      notes: services.notes,
      travel: services.travel,
      dueTasks,
      lowStock,
      pinnedNotes,
      inboxItems,
      travelTrips,
      travelAgendaState,
      travelAgendaMessage,
      agendaSourceFailures,
      hasContent:
        hasHomeContent ||
        hasNotesContent ||
        inboxItems.length > 0 ||
        Object.keys(planning.routineTemplates).length > 0,
      ready,
      today,
      timezone,
      planning,
      planningReferences,
      mixedRecoveryPlan,
      capture,
      scheduleInbox,
      completeInbox,
      discardInbox,
      rescheduleTask,
      removeTask,
      setDailyCapacity,
      createRoutine,
      editRoutine,
      archiveRoutine,
      completeRoutineStep,
      updateRoutineRun,
      scheduleReminder,
      snoozeReminder,
      clearReminder,
      recoverPlanning,
      startMixedRecovery,
      resumeMixedRecovery,
      failNextHomeMutation,
      simulateAgendaFailure,
      simulateAccountSwitch,
      simulateHouseholdSwitch,
      simulateContextSwitch,
      reset,
    }),
    [
      services,
      accountContext,
      householdContext,
      householdMode,
      lowStimulation,
      dueTasks,
      lowStock,
      pinnedNotes,
      inboxItems,
      travelTrips,
      travelAgendaState,
      travelAgendaMessage,
      agendaSourceFailures,
      hasHomeContent,
      hasNotesContent,
      ready,
      today,
      timezone,
      planning,
      planningReferences,
      mixedRecoveryPlan,
      capture,
      scheduleInbox,
      completeInbox,
      discardInbox,
      rescheduleTask,
      removeTask,
      setDailyCapacity,
      createRoutine,
      editRoutine,
      archiveRoutine,
      completeRoutineStep,
      updateRoutineRun,
      scheduleReminder,
      snoozeReminder,
      clearReminder,
      recoverPlanning,
      startMixedRecovery,
      resumeMixedRecovery,
      failNextHomeMutation,
      simulateAgendaFailure,
      simulateAccountSwitch,
      simulateHouseholdSwitch,
      simulateContextSwitch,
      reset,
    ],
  );

  return (
    <LocalDemoContext.Provider value={value}>
      {children}
    </LocalDemoContext.Provider>
  );
}

export function useLocalDemo() {
  const demo = useContext(LocalDemoContext);
  if (!demo)
    throw new Error("useLocalDemo must be used inside LocalDemoProvider");
  return demo;
}

export function useOptionalLocalDemo() {
  return useContext(LocalDemoContext);
}
