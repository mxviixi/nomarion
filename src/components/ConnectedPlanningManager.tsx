import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgendaItem } from "../lib/agenda";
import type { ConnectedAgendaState } from "../lib/connectedAgendaReact";
import {
  lifePlanningService,
  newLifeRequestId,
  type LifePlanningContext,
  type LifePlanningService,
  type LifeReminder,
  type LifeRoutine,
  type LifeRoutineRecurrence,
} from "../lib/lifePlanning";

type Props = {
  context: LifePlanningContext;
  agenda: ConnectedAgendaState;
  service?: LifePlanningService;
};

function timezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function localDate() {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function recurrenceLabel(value: LifeRoutineRecurrence) {
  if (value.kind === "daily") return "Daily";
  if (value.kind === "weekdays") return "Weekdays";
  return "Weekly";
}

function errorText(reason: unknown) {
  return reason instanceof Error
    ? reason.message
    : "That change could not be saved. Try again.";
}

export function ConnectedPlanningManager({
  context,
  agenda,
  service = lifePlanningService,
}: Props) {
  const [routines, setRoutines] = useState<LifeRoutine[]>([]);
  const [reminders, setReminders] = useState<LifeReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [routineTitle, setRoutineTitle] = useState("");
  const [routineSteps, setRoutineSteps] = useState("");
  const [routineRecurrence, setRoutineRecurrence] =
    useState<LifeRoutineRecurrence["kind"]>("daily");
  const [reminderSource, setReminderSource] = useState("");
  const [reminderTime, setReminderTime] = useState("");
  const [pending, setPending] = useState("");
  const generation = useRef(0);
  const requests = useRef(new Map<string, string>());
  const routineDraftId = useRef(crypto.randomUUID());
  const routineRunId = useRef(crypto.randomUUID());
  const reminderDraftId = useRef(crypto.randomUUID());
  const savedRoutineDraft = useRef<LifeRoutine | null>(null);
  const zone = timezone();
  const scope = `${context.userId}:${context.householdId}`;
  const activeContext = useMemo<LifePlanningContext>(
    () => ({
      householdId: context.householdId,
      userId: context.userId,
      viewerId: context.viewerId,
    }),
    [context.householdId, context.userId, context.viewerId],
  );

  const targets = useMemo(() => {
    const byId = new Map<string, AgendaItem>();
    for (const source of agenda.result?.sources ?? []) {
      for (const item of source.items) {
        if (
          ["home", "fitness", "travel", "inbox", "routine"].includes(
            item.source,
          )
        )
          byId.set(`${item.source}:${item.sourceId}`, item);
      }
    }
    return [...byId.values()];
  }, [agenda.result]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const [nextRoutines, nextReminders] = await Promise.all([
        service.listRoutines(activeContext),
        service.listReminders(activeContext),
      ]);
      if (request !== generation.current) return;
      setRoutines(nextRoutines.filter((routine) => !routine.archivedAt));
      setReminders(
        nextReminders.filter((reminder) => reminder.state !== "cleared"),
      );
      setError("");
      setLoading(false);
    } catch (reason) {
      if (request !== generation.current) return;
      setError(errorText(reason));
      setLoading(false);
    }
  }, [activeContext, service]);

  useEffect(() => {
    generation.current += 1;
    requests.current.clear();
    savedRoutineDraft.current = null;
    routineDraftId.current = crypto.randomUUID();
    routineRunId.current = crypto.randomUUID();
    reminderDraftId.current = crypto.randomUUID();
    setRoutines([]);
    setReminders([]);
    setRoutineTitle("");
    setRoutineSteps("");
    setReminderSource("");
    setReminderTime("");
    setNotice("");
    setError("");
    setLoading(true);
    void load();
    const stop = service.subscribe(activeContext, () => void load());
    return () => {
      generation.current += 1;
      stop();
    };
  }, [scope, activeContext, load, service]);

  const requestId = (key: string) => {
    const existing = requests.current.get(key);
    if (existing) return existing;
    const created = newLifeRequestId();
    requests.current.set(key, created);
    return created;
  };
  const perform = async (key: string, action: () => Promise<unknown>) => {
    setPending(key);
    setError("");
    setNotice("");
    try {
      await action();
      requests.current.delete(key);
      await load();
      await agenda.refresh();
      return true;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setPending("");
    }
  };

  const createRoutine = async () => {
    const title = routineTitle.trim();
    const steps = routineSteps
      .split("\n")
      .map((step) => step.trim())
      .filter(Boolean);
    if (!title || !steps.length) {
      setError("Add a routine name and at least one step.");
      return;
    }
    const id = routineDraftId.current;
    const key = `routine-create:${id}`;
    const saved =
      savedRoutineDraft.current?.id === id
        ? savedRoutineDraft.current
        : await service
            .saveRoutine(activeContext, requestId(key), {
              id,
              version: 0,
              title,
              visibility: "personal",
              visibilityConfirmed: false,
              timezone: zone,
              estimatedMinutes: null,
              recurrence:
                routineRecurrence === "weekly"
                  ? { kind: "weekly", days: [new Date().getDay()] }
                  : { kind: routineRecurrence },
              steps: steps.map((step) => ({
                id: crypto.randomUUID(),
                title: step,
              })),
              archived: false,
            })
            .then((routine) => {
              savedRoutineDraft.current = routine;
              return routine;
            })
            .catch((reason) => {
              setError(errorText(reason));
              return null;
            });
    if (!saved) return;
    requests.current.delete(key);
    const runKey = `routine-run:${saved.id}:${localDate()}`;
    const ok = await perform(runKey, () =>
      service.ensureRoutineRun(activeContext, requestId(runKey), {
        id: routineRunId.current,
        routineId: saved.id,
        routineVersion: saved.version,
        localDate: localDate(),
      }),
    );
    if (ok) {
      setRoutineTitle("");
      setRoutineSteps("");
      routineDraftId.current = crypto.randomUUID();
      routineRunId.current = crypto.randomUUID();
      savedRoutineDraft.current = null;
      setNotice("Routine added to Today.");
    }
  };

  const scheduleReminder = async () => {
    const item = targets.find(
      (candidate) =>
        `${candidate.source}:${candidate.sourceId}` === reminderSource,
    );
    if (!item || !reminderTime) {
      setError("Choose an item and reminder time.");
      return;
    }
    const id = reminderDraftId.current;
    const key = `reminder-create:${id}`;
    const ok = await perform(key, () =>
      service.scheduleReminder(activeContext, requestId(key), {
        id,
        version: 0,
        source: item.source as LifeReminder["source"],
        sourceId: item.sourceId,
        dueAt: new Date(reminderTime).toISOString(),
        timezone: zone,
      }),
    );
    if (ok) {
      setReminderTime("");
      reminderDraftId.current = crypto.randomUUID();
      setNotice("In-app reminder scheduled.");
    }
  };

  return (
    <section
      className="local-routines"
      aria-labelledby="connected-planning-title"
    >
      <div className="local-life-section-heading">
        <h2 id="connected-planning-title">Routines & reminders</h2>
        <span>{zone}</span>
      </div>
      <p className="note-muted">
        Reminders appear in Nomarion only. Push notifications are not enabled.
      </p>
      {loading && <p role="status">Loading routines and reminders…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <details>
        <summary>Add a routine</summary>
        <div className="local-routine-form">
          <label>
            Routine name
            <input
              value={routineTitle}
              onChange={(event) => setRoutineTitle(event.target.value)}
            />
          </label>
          <label>
            Steps, one per line
            <textarea
              value={routineSteps}
              onChange={(event) => setRoutineSteps(event.target.value)}
            />
          </label>
          <label>
            Repeat
            <select
              value={routineRecurrence}
              onChange={(event) =>
                setRoutineRecurrence(
                  event.target.value as LifeRoutineRecurrence["kind"],
                )
              }
            >
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          <button disabled={!!pending} onClick={() => void createRoutine()}>
            Add routine
          </button>
        </div>
      </details>
      {routines.map((routine) => {
        const key = `routine-archive:${routine.id}:${routine.version}`;
        return (
          <article key={routine.id}>
            <span className="local-routine-title">
              <strong>{routine.title}</strong>
              <small>
                {recurrenceLabel(routine.recurrence)} · {routine.steps.length}{" "}
                steps · Private
              </small>
            </span>
            <button
              className="secondary"
              disabled={!!pending}
              onClick={() =>
                void perform(key, () =>
                  service.saveRoutine(activeContext, requestId(key), {
                    id: routine.id,
                    version: routine.version,
                    title: routine.title,
                    visibility: routine.visibility,
                    visibilityConfirmed: routine.visibility === "household",
                    timezone: routine.timezone,
                    estimatedMinutes: routine.estimatedMinutes,
                    recurrence: routine.recurrence,
                    steps: routine.steps,
                    archived: true,
                  }),
                )
              }
            >
              Archive
            </button>
          </article>
        );
      })}

      <details>
        <summary>Add an in-app reminder</summary>
        <div className="local-reminder-form">
          <label>
            Item
            <select
              value={reminderSource}
              onChange={(event) => setReminderSource(event.target.value)}
            >
              <option value="">Choose an item</option>
              {targets.map((item) => (
                <option
                  key={`${item.source}:${item.sourceId}`}
                  value={`${item.source}:${item.sourceId}`}
                >
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reminder time
            <input
              type="datetime-local"
              value={reminderTime}
              onChange={(event) => setReminderTime(event.target.value)}
            />
          </label>
          <button disabled={!!pending} onClick={() => void scheduleReminder()}>
            Set reminder
          </button>
        </div>
      </details>
      <div className="local-reminder-list">
        {reminders.map((reminder) => {
          const key = `reminder-clear:${reminder.id}:${reminder.version}`;
          const snoozeKey = `reminder-snooze:${reminder.id}:${reminder.version}`;
          return (
            <article key={reminder.id}>
              <span>
                <strong>
                  {targets.find(
                    (item) =>
                      item.source === reminder.source &&
                      item.sourceId === reminder.sourceId,
                  )?.title ?? "Saved item"}
                </strong>
                <small>
                  {new Date(reminder.dueAt).toLocaleString()} · In app
                </small>
              </span>
              <div>
                <button
                  className="secondary"
                  disabled={!!pending}
                  onClick={() =>
                    void perform(snoozeKey, () =>
                      service.snoozeReminder(
                        activeContext,
                        requestId(snoozeKey),
                        {
                          id: reminder.id,
                          version: reminder.version,
                          dueAt: new Date(
                            Date.now() + 15 * 60_000,
                          ).toISOString(),
                          timezone: zone,
                        },
                      ),
                    )
                  }
                >
                  15 min
                </button>
                <button
                  disabled={!!pending}
                  onClick={() =>
                    void perform(key, () =>
                      service.clearReminder(activeContext, requestId(key), {
                        id: reminder.id,
                        version: reminder.version,
                      }),
                    )
                  }
                >
                  Clear
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
