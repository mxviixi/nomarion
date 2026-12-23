import {
  CalendarClock,
  Bell,
  Check,
  PackagePlus,
  ClipboardPlus,
  Dumbbell,
  HeartPulse,
  House,
  Inbox,
  Plane,
  StickyNote,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ALL_AGENDA_SOURCES,
  agendaDate,
  buildAgendaSnapshot,
  inboxAgendaSource,
  routineAgendaSource,
  travelAgendaItems,
  type AgendaItem as SharedAgendaItem,
  type AgendaSource,
} from "../lib/agenda";
import {
  buildDailyPlan,
  eligibleDailyItems,
  explicitWaitingItems,
  selectNext,
  type InAppReminder,
  type RoutineRun,
  type RoutineTemplate,
} from "../lib/dailyPlanning";
import {
  useLocalDemo,
  type LocalDemoInboxItem,
  type LocalDemoTask,
} from "../lib/localDemo";
import { TodayFirstUse } from "./Dashboard";

function dueLabel(value: string, householdToday: string) {
  const due = new Date(`${value}T00:00:00Z`);
  const today = new Date(`${householdToday}T00:00:00Z`);
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(due);
}

function todayLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

type AgendaItem = SharedAgendaItem & {
  tone: "home" | "fitness" | "health" | "travel" | "inbox" | "routine";
  icon: LucideIcon;
  action: string;
};

function AgendaCard({
  item,
  today,
  timezone,
  onComplete,
}: {
  item: AgendaItem;
  today: string;
  timezone: string;
  onComplete?: () => void;
}) {
  const Icon = item.icon;
  const date = agendaDate(item, timezone);
  return (
    <div className="local-agenda-card-row">
      <Link to={item.path} className={`local-today-card ${item.tone}`}>
        <span className="local-today-card-icon">
          <Icon aria-hidden="true" />
        </span>
        <span>
          <strong>{item.title}</strong>
          <small>
            {item.contextLabel} · {item.ownership.label}
          </small>
          <small className="local-today-date">{dueLabel(date, today)}</small>
        </span>
        <span
          className={`local-today-card-action ${item.action === "Start" ? "" : "secondary-action"}`}
        >
          {item.action}
        </span>
      </Link>
      {onComplete ? (
        <button type="button" className="secondary" onClick={onComplete}>
          Complete
        </button>
      ) : null}
    </div>
  );
}

function decorateAgendaItem(item: SharedAgendaItem): AgendaItem {
  const presentation = {
    home: { tone: "home" as const, icon: House, action: "Open" },
    fitness: { tone: "fitness" as const, icon: Dumbbell, action: "Start" },
    health: { tone: "health" as const, icon: HeartPulse, action: "Open" },
    travel: { tone: "travel" as const, icon: Plane, action: "Open" },
    inbox: { tone: "inbox" as const, icon: Inbox, action: "Review" },
    routine: { tone: "routine" as const, icon: ListChecks, action: "Continue" },
  }[item.source];
  return { ...item, ...presentation };
}

export function LocalToday() {
  const {
    dueTasks,
    inboxItems,
    hasContent,
    ready,
    removeTask,
    rescheduleTask,
    timezone,
    today,
    travelTrips,
    travelAgendaState,
    travelAgendaMessage,
    agendaSourceFailures,
    householdName,
    scheduleInbox,
    completeInbox,
    discardInbox,
    planning,
    planningReferences,
    createRoutine,
    editRoutine,
    archiveRoutine,
    completeRoutineStep,
    updateRoutineRun,
    scheduleReminder,
    snoozeReminder,
    clearReminder,
    recoverPlanning,
    mixedRecoveryPlan,
    startMixedRecovery,
    resumeMixedRecovery,
  } = useLocalDemo();
  const [savingTask, setSavingTask] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [simulateMixedFailure, setSimulateMixedFailure] = useState(false);
  // Fitness and Health remain fictional fixtures, as in the existing local demo.
  const items: AgendaItem[] = [
    ...dueTasks.flatMap((task): AgendaItem[] =>
      task.dueDate
        ? [
            {
              id: `home:${task.id}`,
              source: "home",
              sourceId: task.id,
              title: task.title,
              path: `/local/home/maintenance/${task.planId}`,
              contextLabel: "Home",
              timing: { kind: "all-day", date: task.dueDate },
              status: "open",
              ownership: {
                scope: "household",
                ownerId: null,
                label: householdName,
                privacy: "household",
              },
              estimatedMinutes: null,
              tone: "home",
              icon: House,
              action: "Open",
            },
          ]
        : [],
    ),
    {
      id: "demo-workout",
      source: "fitness",
      sourceId: "demo-workout",
      title: "Strength workout",
      path: "/local/fitness",
      contextLabel: "Fitness · 35 minutes",
      timing: { kind: "all-day", date: today },
      status: "open",
      ownership: {
        scope: "personal",
        ownerId: "alex",
        label: "Private",
        privacy: "private",
      },
      estimatedMinutes: 35,
      tone: "fitness",
      icon: Dumbbell,
      action: "Start",
    },
    {
      id: "demo-physical",
      source: "health",
      sourceId: "demo-physical",
      title: "Annual physical",
      path: "/local/health",
      contextLabel: "Health",
      timing: { kind: "all-day", date: "2026-10-06" },
      status: "open",
      ownership: {
        scope: "personal",
        ownerId: "alex",
        label: "Private",
        privacy: "private",
      },
      estimatedMinutes: null,
      tone: "health",
      icon: HeartPulse,
      action: "Open",
    },
    ...travelAgendaItems(travelTrips, {
      userId: "alex",
      householdLabel: householdName,
    }).map((item): AgendaItem => ({
      ...item,
      path: "/local/travel",
      tone: "travel",
      icon: Plane,
      action: "Open",
    })),
  ];
  const inboxSource = inboxAgendaSource(
    {
      state: "ready",
      records: inboxItems.map((item) => ({
        id: item.id,
        version: item.version,
        title: item.title,
        date: item.dueDate,
        time: item.time,
        timezone: item.timezone,
        visibility: item.visibility,
        ownerId: item.ownerId,
        assigneeId: item.assigneeId,
        estimatedMinutes: item.estimatedMinutes,
        state: item.state,
      })),
    },
    { householdLabel: householdName },
  );
  const routineSource = routineAgendaSource(
    {
      state: "ready",
      records: Object.values(planning.routineRuns).map((run) => ({
        id: run.id,
        version: run.routineVersion,
        routineId: run.routineId,
        title: run.title,
        date: run.localDate,
        timezone,
        visibility: run.visibility,
        ownerId: "alex",
        estimatedMinutes: run.estimatedMinutes,
        state: run.state,
      })),
    },
    { householdLabel: householdName },
  );
  const adapterItems = [...inboxSource.items, ...routineSource.items].map(
    decorateAgendaItem,
  );
  items.push(...adapterItems);

  const sourceResult = (source: AgendaSource) => ({
    source,
    state: !ready
      ? ("loading" as const)
      : agendaSourceFailures.includes(source)
        ? ("failed" as const)
        : source === "travel"
          ? travelAgendaState
          : ("loaded" as const),
    items:
      ready &&
      !agendaSourceFailures.includes(source) &&
      (source !== "travel" || travelAgendaState === "loaded")
        ? items.filter((item) => item.source === source)
        : [],
    message:
      source === "travel" && travelAgendaState === "failed"
        ? travelAgendaMessage
        : agendaSourceFailures.includes(source)
          ? `${source[0].toUpperCase()}${source.slice(1)} could not be included right now.`
          : undefined,
  });
  const agenda = buildAgendaSnapshot(
    [
      sourceResult("home"),
      sourceResult("fitness"),
      sourceResult("health"),
      sourceResult("travel"),
      agendaSourceFailures.includes("inbox")
        ? {
            source: "inbox" as const,
            state: "failed" as const,
            items: [],
            message: "Inbox could not be included right now.",
          }
        : inboxSource,
      agendaSourceFailures.includes("routine")
        ? {
            source: "routine" as const,
            state: "failed" as const,
            items: [],
            message: "Routines could not be included right now.",
          }
        : routineSource,
    ],
    { today, timezone },
    ALL_AGENDA_SOURCES,
  );
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const uiItems = (prioritized: typeof agenda.today) =>
    prioritized.flatMap((item) => {
      const match = itemsById.get(item.id);
      return match ? [match] : [];
    });
  const currentItems = [...agenda.overdue, ...agenda.today];
  const allOpenAgendaItems = [...currentItems, ...agenda.comingUp];
  const eligibleItems = eligibleDailyItems(
    currentItems,
    planning.preferences,
    today,
  );
  const dailyPlan = buildDailyPlan(eligibleItems, planning.capacity);
  const nextSelection = selectNext(dailyPlan);
  const focusItems = uiItems(dailyPlan.now);
  const nextItem = focusItems[0];
  const laterItems = focusItems.slice(1);
  const overflowItems = uiItems(dailyPlan.later);
  const explicitWaiting = uiItems(
    explicitWaitingItems(allOpenAgendaItems, planning.preferences),
  );
  const upcomingItems = uiItems(
    eligibleDailyItems(agenda.comingUp, planning.preferences, today),
  ).slice(0, 3);
  const overdueTaskIds = new Set(
    agenda.overdue
      .filter((item) => item.source === "home")
      .map((item) => item.sourceId),
  );
  const overdueTasks = dueTasks.filter(
    (task) =>
      overdueTaskIds.has(task.id) &&
      !planning.preferences[`home:${task.id}`]?.waiting &&
      !planning.preferences[`home:${task.id}`]?.discarded,
  );
  const partialSources = [
    ...agenda.incompleteSources,
    ...agenda.missingSources.map((source) => ({
      source,
      state: "failed" as const,
      items: [],
      message: `${source[0].toUpperCase()}${source.slice(1)} is not connected to Today.`,
    })),
  ];
  const mixedRecoveryCandidates = (["home", "inbox", "routine"] as const)
    .map((source) =>
      planningReferences.find(
        (reference) =>
          reference.source === source &&
          reference.accessible &&
          reference.state === "open",
      ),
    )
    .filter((reference) => reference !== undefined);
  const unsupportedRecoveryCandidate = planningReferences.find(
    (reference) =>
      reference.accessible &&
      reference.state === "open" &&
      reference.source === "travel",
  );

  function agendaCompletion(item: AgendaItem) {
    if (item.source === "inbox") return () => completeInbox(item.sourceId);
    if (item.source === "routine")
      return () => updateRoutineRun(item.sourceId, "complete");
    return undefined;
  }

  async function recover(
    task: LocalDemoTask,
    action: "today" | "reschedule" | "remove",
    date?: string,
  ) {
    setSavingTask(task.id);
    setNotice("");
    setError("");
    try {
      if (action === "remove") await removeTask(task.id);
      else await rescheduleTask(task.id, action === "today" ? today : date!);
      setNotice(
        action === "remove"
          ? `Removed “${task.title}” from your plan.`
          : action === "today"
            ? `Kept “${task.title}” in today’s plan.`
            : `Rescheduled “${task.title}”.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "That change could not be saved. Please try again.",
      );
    } finally {
      setSavingTask("");
    }
  }

  return (
    <main className="local-demo-page local-today">
      <header className="local-demo-section-heading">
        <p className="eyebrow">{todayLabel(today)}</p>
        <h1>Your life today</h1>
        <p aria-live="polite">
          {!ready
            ? "Gathering your update…"
            : !hasContent
              ? "Let’s add the first thing worth remembering."
              : focusItems.length
                ? `${focusItems.length} ${focusItems.length === 1 ? "thing is" : "things are"} in today’s focus.`
                : agenda.allCaughtUpForToday
                  ? "You’re all caught up for today."
                  : "Showing the spaces that are available right now."}
        </p>
      </header>

      {ready && partialSources.length > 0 && (
        <section
          className="local-source-notice"
          aria-labelledby="local-source-notice-title"
          role="status"
        >
          <h2 id="local-source-notice-title">Some spaces are not included</h2>
          <p>
            {partialSources
              .map(
                (source) =>
                  source.message ??
                  `${source.source[0].toUpperCase()}${source.source.slice(1)} is unavailable.`,
              )
              .join(" ")}
          </p>
        </section>
      )}

      {ready && !hasContent ? <TodayFirstUse local /> : null}

      {(!ready || hasContent) && (
        <nav className="local-today-quick" aria-label="Quick add">
          <Link to="/local/add">
            <ClipboardPlus aria-hidden="true" />
            <span>Task</span>
          </Link>
          <Link to="/local/notes/new">
            <StickyNote aria-hidden="true" />
            <span>Note</span>
          </Link>
          <Link to="/local/fitness">
            <Dumbbell aria-hidden="true" />
            <span>Workout</span>
          </Link>
          <Link to="/local/home/inventory?add=supply">
            <PackagePlus aria-hidden="true" />
            <span>Supply</span>
          </Link>
        </nav>
      )}

      {(!ready || hasContent) && (
        <section
          className="local-today-up-next"
          aria-labelledby="today-agenda-title"
        >
          <div className="local-life-section-heading">
            <h2 id="today-agenda-title">Next</h2>
            <span>
              {planning.capacity.maxItems ?? "No"}-item ·{" "}
              {planning.capacity.maxMinutes ?? "No"}-minute limit
            </span>
          </div>
          {ready && (
            <div className="local-today-feed local-today-timeline">
              {nextItem ? (
                <>
                  <p className="local-next-reason">{nextSelection.reason}</p>
                  <AgendaCard
                    item={nextItem}
                    today={today}
                    timezone={timezone}
                    onComplete={agendaCompletion(nextItem)}
                  />
                </>
              ) : (
                <p className="local-today-empty">Nothing needs action now.</p>
              )}
            </div>
          )}
        </section>
      )}

      {ready && hasContent && laterItems.length > 0 && (
        <section className="local-today-up-next" aria-labelledby="later-title">
          <div className="local-life-section-heading">
            <h2 id="later-title">Later today</h2>
            <span>{laterItems.length} more within today’s capacity</span>
          </div>
          <div className="local-today-feed local-today-timeline">
            {laterItems.map((item) => (
              <AgendaCard
                key={item.id}
                item={item}
                today={today}
                timezone={timezone}
                onComplete={agendaCompletion(item)}
              />
            ))}
          </div>
        </section>
      )}

      {ready && overflowItems.length > 0 && (
        <section
          className="local-focus-waiting"
          aria-labelledby="overload-title"
        >
          <h2 id="overload-title">Protected from overload</h2>
          <p>
            {overflowItems.length} more{" "}
            {overflowItems.length === 1 ? "item is" : "items are"} still saved,
            but outside today’s configured capacity.
          </p>
          <div className="local-today-feed">
            {overflowItems.map((item) => (
              <AgendaCard
                key={item.id}
                item={item}
                today={today}
                timezone={timezone}
                onComplete={agendaCompletion(item)}
              />
            ))}
          </div>
        </section>
      )}

      {ready && explicitWaiting.length > 0 && (
        <section
          className="local-focus-waiting"
          aria-labelledby="waiting-title"
        >
          <h2 id="waiting-title">Waiting</h2>
          <p>
            {explicitWaiting.length} intentionally paused{" "}
            {explicitWaiting.length === 1 ? "item is" : "items are"} still saved
            outside today’s focus.
          </p>
          <div className="local-today-feed">
            {explicitWaiting.map((item) => (
              <AgendaCard
                key={item.id}
                item={item}
                today={today}
                timezone={timezone}
              />
            ))}
          </div>
        </section>
      )}

      {ready && overdueTasks.length > 0 && (
        <section className="local-recovery" aria-labelledby="recovery-title">
          <div className="local-life-section-heading">
            <h2 id="recovery-title">Reset overdue items</h2>
            <span>No guilt, just a next step</span>
          </div>
          <p>Keep what still matters, choose a better day, or let it go.</p>
          {overdueTasks.length > 1 ? (
            <button
              type="button"
              className="secondary local-recovery-batch"
              onClick={() =>
                recoverPlanning(
                  overdueTasks.map((task) => `home:${task.id}`),
                  "waiting",
                )
              }
            >
              Move all to Waiting
            </button>
          ) : null}
          {overdueTasks.length > 1 ? (
            <small className="local-planning-note">
              This hides them from Today in this local planning session. Their
              Home records stay unchanged.
            </small>
          ) : null}
          <div className="local-recovery-list">
            {overdueTasks.map((task) => (
              <RecoveryTask
                key={task.id}
                task={task}
                today={today}
                busy={savingTask === task.id}
                recover={recover}
              />
            ))}
          </div>
        </section>
      )}

      {ready && (mixedRecoveryPlan || mixedRecoveryCandidates.length >= 2) ? (
        <section
          className="local-recovery local-mixed-recovery"
          aria-labelledby="mixed-recovery-title"
        >
          <div className="local-life-section-heading">
            <h2 id="mixed-recovery-title">Mixed-source reset plan</h2>
            <span>Visible, resumable steps</span>
          </div>
          <p>
            Home moves to tomorrow, Inbox and routine work defer locally, and
            unsupported sources remain clearly marked. Confirmed steps are never
            repeated.
          </p>
          {!mixedRecoveryPlan ? (
            <>
              <label className="local-recovery-failure-toggle">
                <input
                  type="checkbox"
                  checked={simulateMixedFailure}
                  onChange={(event) =>
                    setSimulateMixedFailure(event.target.checked)
                  }
                />
                Simulate one Home failure for local retry review
              </label>
              <button
                type="button"
                onClick={() =>
                  void startMixedRecovery(
                    [
                      ...mixedRecoveryCandidates
                        .slice(0, 3)
                        .map((item) => item.key),
                      ...(unsupportedRecoveryCandidate
                        ? [unsupportedRecoveryCandidate.key]
                        : []),
                    ],
                    simulateMixedFailure ? "home" : undefined,
                  )
                }
              >
                Run mixed reset plan
              </button>
            </>
          ) : (
            <div className="local-mixed-recovery-results" role="status">
              <strong>
                {mixedRecoveryPlan.state === "complete"
                  ? "Reset plan finished"
                  : "Some steps need another try"}
              </strong>
              <ol>
                {mixedRecoveryPlan.steps.map((step) => (
                  <li key={step.id}>
                    <span>
                      {step.command.source} · {step.command.action}
                    </span>
                    <span>
                      {step.state} · {step.attempts}{" "}
                      {step.attempts === 1 ? "attempt" : "attempts"}
                    </span>
                  </li>
                ))}
              </ol>
              {mixedRecoveryPlan.state === "needs-retry" ? (
                <button
                  type="button"
                  onClick={() => void resumeMixedRecovery()}
                >
                  Retry failed steps
                </button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}

      {ready ? (
        <RoutinePanel
          templates={Object.values(planning.routineTemplates)}
          runs={Object.values(planning.routineRuns)}
          createRoutine={createRoutine}
          editRoutine={editRoutine}
          archiveRoutine={archiveRoutine}
          completeStep={completeRoutineStep}
          updateRun={updateRoutineRun}
        />
      ) : null}

      {ready ? (
        <ReminderPanel
          items={items.filter((item) =>
            planningReferences.some(
              (reference) =>
                reference.key === item.id &&
                reference.accessible &&
                reference.state === "open",
            ),
          )}
          reminders={planning.reminders}
          schedule={(sourceKey, dueAt) =>
            scheduleReminder(sourceKey, undefined, dueAt)
          }
          snooze={(reminderId, dueAt) =>
            snoozeReminder(reminderId, 10, undefined, dueAt)
          }
          clear={clearReminder}
        />
      ) : null}

      {ready &&
        inboxItems.some(
          (item) => item.state === "open" && item.dueDate === null,
        ) && (
          <section className="local-inbox" aria-labelledby="inbox-title">
            <div className="local-life-section-heading">
              <h2 id="inbox-title">Inbox</h2>
              <span>
                {
                  inboxItems.filter(
                    (item) => item.state === "open" && item.dueDate === null,
                  ).length
                }{" "}
                unscheduled
              </span>
            </div>
            <div className="local-inbox-list">
              {inboxItems
                .filter(
                  (item) => item.state === "open" && item.dueDate === null,
                )
                .map((item) => (
                  <InboxItem
                    key={item.id}
                    item={item}
                    today={today}
                    schedule={(id, date) => {
                      scheduleInbox(id, date);
                      setNotice("Date saved in your private Inbox.");
                    }}
                    discard={discardInbox}
                  />
                ))}
            </div>
          </section>
        )}

      {ready && hasContent && upcomingItems.length > 0 && (
        <section
          className="local-today-up-next"
          aria-labelledby="coming-up-title"
        >
          <div className="local-life-section-heading">
            <h2 id="coming-up-title">Coming up</h2>
          </div>
          <div className="local-today-feed local-today-timeline">
            {upcomingItems.map((item) => (
              <AgendaCard
                key={item.id}
                item={item}
                today={today}
                timezone={timezone}
                onComplete={agendaCompletion(item)}
              />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function RoutinePanel({
  templates,
  runs,
  createRoutine,
  editRoutine,
  archiveRoutine,
  completeStep,
  updateRun,
}: {
  templates: RoutineTemplate[];
  runs: RoutineRun[];
  createRoutine(title: string, steps: string[]): void;
  editRoutine(routineId: string, title: string, steps: string[]): void;
  archiveRoutine(routineId: string): void;
  completeStep(runId: string, stepId: string): void;
  updateRun(runId: string, action: "defer" | "complete"): void;
}) {
  const [title, setTitle] = useState("");
  const [steps, setSteps] = useState("");
  const [notice, setNotice] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const orderedSteps = steps
      .split("\n")
      .map((step) => step.trim())
      .filter(Boolean);
    if (!title.trim() || orderedSteps.length === 0) return;
    createRoutine(title.trim(), orderedSteps);
    setTitle("");
    setSteps("");
    setNotice("Routine created for today.");
  }

  return (
    <section className="local-routines" aria-labelledby="routines-title">
      <div className="local-life-section-heading">
        <h2 id="routines-title">Routines</h2>
        <span>Reusable daily steps</span>
      </div>
      {templates
        .filter((template) => !template.archived)
        .map((template) => (
          <RoutineTemplateEditor
            key={template.id}
            template={template}
            editRoutine={editRoutine}
            archiveRoutine={archiveRoutine}
          />
        ))}
      {runs.length > 0 ? (
        <div className="local-routine-history-heading">
          <strong>Run history</strong>
          <span>{runs.length} saved local run</span>
        </div>
      ) : null}
      {runs.map((run) => (
        <article key={run.id} aria-label={run.title}>
          <div className="local-routine-title">
            <ListChecks aria-hidden="true" />
            <span>
              <strong>{run.title}</strong>
              <small>
                {run.state === "complete"
                  ? "Complete today"
                  : run.state === "deferred"
                    ? "Deferred"
                    : `Open · ${run.localDate}`}
              </small>
            </span>
          </div>
          <ol>
            {run.steps.map((step) => (
              <li key={step.id}>
                <span>{step.title}</span>
                {step.complete ? (
                  <span className="local-routine-done">
                    <Check aria-hidden="true" /> Done
                  </span>
                ) : run.state !== "open" ? (
                  <span className="local-routine-done">Not active</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => completeStep(run.id, step.id)}
                  >
                    Complete step
                  </button>
                )}
              </li>
            ))}
          </ol>
          {run.state === "open" ? (
            <div className="local-routine-run-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => updateRun(run.id, "defer")}
              >
                Defer whole run
              </button>
              <button
                type="button"
                onClick={() => updateRun(run.id, "complete")}
              >
                Complete whole run
              </button>
            </div>
          ) : null}
        </article>
      ))}
      <details>
        <summary>Create a daily routine</summary>
        <form onSubmit={submit} className="local-routine-form">
          <label>
            Routine name
            <input
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </label>
          <label>
            Ordered steps
            <span>Enter one step per line.</span>
            <textarea
              value={steps}
              rows={3}
              maxLength={500}
              onChange={(event) => setSteps(event.target.value)}
              required
            />
          </label>
          <button type="submit">Create routine</button>
        </form>
      </details>
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}

function RoutineTemplateEditor({
  template,
  editRoutine,
  archiveRoutine,
}: {
  template: RoutineTemplate;
  editRoutine(routineId: string, title: string, steps: string[]): void;
  archiveRoutine(routineId: string): void;
}) {
  const [title, setTitle] = useState(template.title);
  const [steps, setSteps] = useState(
    template.steps.map((step) => step.title).join("\n"),
  );
  const [notice, setNotice] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const orderedSteps = steps
      .split("\n")
      .map((step) => step.trim())
      .filter(Boolean);
    if (!title.trim() || orderedSteps.length === 0) return;
    editRoutine(template.id, title.trim(), orderedSteps);
    setNotice("Template updated. Today’s existing run keeps its history.");
  }

  return (
    <details
      className="local-routine-template"
      aria-label={`Edit ${template.title}`}
    >
      <summary>Edit or archive {template.title}</summary>
      <form className="local-routine-form" onSubmit={submit}>
        <label>
          Template name
          <input
            value={title}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            required
          />
        </label>
        <label>
          Template steps
          <textarea
            value={steps}
            rows={3}
            maxLength={500}
            onChange={(event) => setSteps(event.target.value)}
            required
          />
        </label>
        <div className="local-routine-template-actions">
          <button type="submit">Save template edit</button>
          <button
            type="button"
            className="secondary"
            onClick={() => archiveRoutine(template.id)}
          >
            Archive template
          </button>
        </div>
      </form>
      {notice ? <p role="status">{notice}</p> : null}
    </details>
  );
}

function ReminderPanel({
  items,
  reminders,
  schedule,
  snooze,
  clear,
}: {
  items: AgendaItem[];
  reminders: Record<string, InAppReminder>;
  schedule(sourceKey: string, dueAt?: string): void;
  snooze(reminderId: string, dueAt?: string): void;
  clear(reminderId: string): void;
}) {
  const [sourceKey, setSourceKey] = useState(items[0]?.id ?? "");
  const [futureTime, setFutureTime] = useState(() =>
    new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16),
  );
  const active = Object.values(reminders).filter(
    (reminder) => reminder.status !== "cleared",
  );
  const safeTitle = (item: AgendaItem) =>
    item.source === "health" ? "Private Health reminder" : item.title;
  const titles = new Map(items.map((item) => [item.id, safeTitle(item)]));

  return (
    <section className="local-reminders" aria-labelledby="reminders-title">
      <div className="local-life-section-heading">
        <h2 id="reminders-title">In-app reminders</h2>
        <span>While this demo is open</span>
      </div>
      <p className="local-planning-note">
        These appear only inside this running local demo. They do not send an
        OS, background, email or text notification.
      </p>
      {items.length > 0 ? (
        <form
          className="local-reminder-form"
          onSubmit={(event) => event.preventDefault()}
        >
          <label>
            Item
            <select
              value={sourceKey}
              onChange={(event) => setSourceKey(event.target.value)}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {safeTitle(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Future time
            <input
              type="datetime-local"
              value={futureTime}
              onChange={(event) => setFutureTime(event.target.value)}
              required
            />
          </label>
          <button
            type="button"
            onClick={() => sourceKey && schedule(sourceKey)}
          >
            <Bell aria-hidden="true" /> Remind me now
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!sourceKey || !futureTime}
            onClick={() =>
              sourceKey &&
              schedule(sourceKey, new Date(futureTime).toISOString())
            }
          >
            Schedule future reminder
          </button>
        </form>
      ) : (
        <p>No accessible item is available for a reminder.</p>
      )}
      <div className="local-reminder-list">
        {active.map((reminder) => (
          <ReminderCard
            key={reminder.id}
            reminder={reminder}
            title={titles.get(reminder.sourceKey) ?? "Item unavailable"}
            snooze={snooze}
            clear={clear}
          />
        ))}
      </div>
    </section>
  );
}

function ReminderCard({
  reminder,
  title,
  snooze,
  clear,
}: {
  reminder: InAppReminder;
  title: string;
  snooze(reminderId: string, dueAt?: string): void;
  clear(reminderId: string): void;
}) {
  const [futureTime, setFutureTime] = useState(() =>
    new Date(Date.parse(reminder.dueAt) + 60 * 60_000)
      .toISOString()
      .slice(0, 16),
  );
  return (
    <article aria-label="In-app reminder">
      <span>
        <strong>{title}</strong>
        <small role={reminder.status === "due" ? "status" : undefined}>
          {reminder.status === "due"
            ? "Due now in this demo"
            : reminder.status === "snoozed"
              ? "Snoozed in this demo"
              : "Scheduled in this demo"}
        </small>
      </span>
      <div>
        <button
          type="button"
          className="secondary"
          onClick={() => snooze(reminder.id)}
        >
          Snooze 10 minutes
        </button>
        <details>
          <summary>Edit time</summary>
          <label>
            New reminder time
            <input
              type="datetime-local"
              value={futureTime}
              onChange={(event) => setFutureTime(event.target.value)}
              required
            />
          </label>
          <button
            type="button"
            disabled={!futureTime}
            onClick={() =>
              snooze(reminder.id, new Date(futureTime).toISOString())
            }
          >
            Reschedule reminder
          </button>
        </details>
        <button
          type="button"
          className="secondary"
          onClick={() => clear(reminder.id)}
        >
          Clear
        </button>
      </div>
    </article>
  );
}

function InboxItem({
  item,
  today,
  schedule,
  discard,
}: {
  item: LocalDemoInboxItem;
  today: string;
  schedule(id: string, dueDate: string): void;
  discard(id: string): void;
}) {
  const [date, setDate] = useState(item.dueDate ?? today);
  const [saved, setSaved] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    schedule(item.id, date);
    setSaved(true);
  }
  return (
    <article aria-label={item.title}>
      <div className="local-inbox-summary">
        <Inbox aria-hidden="true" />
        <span>
          <strong>{item.title}</strong>
          <small>Personal Inbox · Only you</small>
          {item.dueDate ? (
            <small className="local-today-date">
              Scheduled · {dueLabel(item.dueDate, today)}
            </small>
          ) : null}
        </span>
      </div>
      <div className="local-inbox-actions">
        <details>
          <summary>{item.dueDate ? "Change date" : "Schedule"}</summary>
          <form onSubmit={submit}>
            <label>
              Date
              <input
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setSaved(false);
                }}
                required
              />
            </label>
            <button type="submit">Save date</button>
          </form>
        </details>
        <button
          type="button"
          className="secondary"
          onClick={() => discard(item.id)}
        >
          Discard
        </button>
      </div>
      {saved ? <p role="status">Date saved in your private Inbox.</p> : null}
    </article>
  );
}

function RecoveryTask({
  task,
  today,
  busy,
  recover,
}: {
  task: LocalDemoTask;
  today: string;
  busy: boolean;
  recover(
    task: LocalDemoTask,
    action: "today" | "reschedule" | "remove",
    date?: string,
  ): Promise<void>;
}) {
  const [date, setDate] = useState(today);
  function reschedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void recover(task, "reschedule", date);
  }
  return (
    <article>
      <div>
        <CalendarClock aria-hidden="true" />
        <span>
          <strong>{task.title}</strong>
          <small>{dueLabel(task.dueDate!, today)}</small>
        </span>
      </div>
      <div className="local-recovery-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => void recover(task, "today")}
        >
          Keep today
        </button>
        <details>
          <summary>Choose a date</summary>
          <form onSubmit={reschedule}>
            <label>
              New date
              <input
                type="date"
                min={today}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              Reschedule
            </button>
          </form>
        </details>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void recover(task, "remove")}
        >
          No longer needed
        </button>
      </div>
    </article>
  );
}
