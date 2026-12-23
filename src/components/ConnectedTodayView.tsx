import {
  CalendarClock,
  Check,
  Dumbbell,
  HeartPulse,
  House,
  Inbox,
  ListChecks,
  Map,
} from "lucide-react";
import { Link } from "react-router-dom";
import type {
  AgendaItem,
  AgendaSource,
  AgendaSourceResult,
  PrioritizedAgendaItem,
} from "../lib/agenda";
import {
  buildDailyPlan,
  eligibleDailyItems,
  explicitWaitingItems,
  type DailyCapacity,
  type ItemPreference,
} from "../lib/dailyPlanning";
import type { ConnectedAgendaState } from "../lib/connectedAgendaReact";
import type { LifeRecoveryAction } from "../lib/lifePlanning";
import "./ConnectedTodayView.css";

const sourceLabels: Record<AgendaSource, string> = {
  home: "Home",
  fitness: "Fitness",
  health: "Health",
  travel: "Travel",
  inbox: "Inbox",
  routine: "Routine",
};

const sourceIcons = {
  home: House,
  fitness: Dumbbell,
  health: HeartPulse,
  travel: Map,
  inbox: Inbox,
  routine: ListChecks,
} as const;

function displayTitle(item: AgendaItem): string {
  return item.sensitivity === "health" ? "Health appointment" : item.title;
}

function timingLabel(item: PrioritizedAgendaItem, timezone: string): string {
  if (item.timing.kind === "all-day") return item.priorityReason;
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    weekday: item.priority === "coming-up" ? "short" : undefined,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(item.timing.startsAt));
}

function AgendaCard({
  item,
  timezone,
  action,
}: {
  item: PrioritizedAgendaItem;
  timezone: string;
  action?: ConnectedTodayAction;
}) {
  const Icon = sourceIcons[item.source];
  return (
    <article className={`connected-agenda-card ${item.source}`}>
      <Link className="connected-agenda-card__main" to={item.path}>
        <span className="connected-agenda-card__icon">
          <Icon aria-hidden="true" />
        </span>
        <span className="connected-agenda-card__copy">
          <strong>{displayTitle(item)}</strong>
          <small>
            {sourceLabels[item.source]} · {item.ownership.label}
          </small>
          <small>{timingLabel(item, timezone)}</small>
        </span>
        <span className="connected-agenda-card__action">Open</span>
      </Link>
      {action?.canComplete(item) && item.capabilities?.includes("complete") && (
        <button
          className="connected-agenda-card__complete"
          type="button"
          disabled={action.pendingItemId === item.id}
          onClick={() => void action.complete(item)}
          aria-label={`Complete ${displayTitle(item)}`}
        >
          <Check aria-hidden="true" />
          {action.pendingItemId === item.id ? "Saving…" : "Complete"}
        </button>
      )}
    </article>
  );
}

export type ConnectedTodayAction = {
  canComplete(item: PrioritizedAgendaItem): boolean;
  complete(item: PrioritizedAgendaItem): Promise<void>;
  pendingItemId: string | null;
  error: string;
};

export type ConnectedTodayPlanning = {
  capacity: DailyCapacity;
  preferences: Record<string, ItemPreference>;
  savingCapacity: boolean;
  recovering: boolean;
  notice: string;
  saveCapacity(capacity: DailyCapacity): Promise<void>;
  recoverOverdue(
    action: LifeRecoveryAction,
    rescheduleDate?: string,
  ): Promise<void>;
};

function SourceNotice({ result }: { result: AgendaSourceResult }) {
  const state = result.state;
  return (
    <li>
      <strong>{sourceLabels[result.source]}</strong>: {result.message ?? state}
    </li>
  );
}

export function ConnectedTodayView({
  agenda,
  action,
  planning,
}: {
  agenda: ConnectedAgendaState;
  action?: ConnectedTodayAction;
  planning?: ConnectedTodayPlanning;
}) {
  if (agenda.status !== "ready" || !agenda.result || !agenda.context) {
    return (
      <section className="connected-agenda-status" aria-busy="true">
        <p role="status">Gathering your update…</p>
      </section>
    );
  }

  const { snapshot, sources } = agenda.result;
  const todayDate =
    snapshot.today[0]?.agendaDate ??
    new Intl.DateTimeFormat("en-CA", {
      timeZone: agenda.context.timezone,
    }).format(new Date());
  const allTodayCandidates = [...snapshot.overdue, ...snapshot.today];
  const todayCandidates = eligibleDailyItems(
    allTodayCandidates,
    planning?.preferences ?? {},
    todayDate,
  );
  const capacity = planning?.capacity ?? { maxItems: 3, maxMinutes: 90 };
  const plan = buildDailyPlan(todayCandidates, capacity);
  const recoverableOverdue = todayCandidates.filter(
    (item) => item.priority === "overdue" && item.source !== "health",
  );
  const next = plan.now[0] ?? null;
  const later = [...plan.now.slice(1), ...plan.later];
  const sourceWaiting = sources.flatMap((source) =>
    source.state === "loaded"
      ? source.items.filter((item) => item.status === "skipped")
      : [],
  );
  const waiting = [
    ...sourceWaiting,
    ...explicitWaitingItems(allTodayCandidates, planning?.preferences ?? {}),
  ].filter(
    (item, index, items) =>
      items.findIndex((candidate) => candidate.id === item.id) === index,
  );
  const scheduledInbox = sources.find((source) => source.source === "inbox");
  const sourceProblems = sources.filter(
    (source) => source.state !== "loaded" && source.state !== "disabled",
  );
  const disabledSources = sources.filter(
    (source) => source.state === "disabled",
  );

  return (
    <div className="connected-agenda">
      {action?.error && (
        <p className="connected-agenda-action-error" role="alert">
          {action.error}
        </p>
      )}
      {planning && (
        <section
          className="connected-agenda-planning"
          aria-labelledby="connected-capacity-title"
        >
          <div>
            <h2 id="connected-capacity-title">Daily capacity</h2>
            <p>Keep Today realistic. Overflow stays visible under Later.</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void planning.saveCapacity({
                maxItems: Number(data.get("maxItems")),
                maxMinutes: Number(data.get("maxMinutes")),
              });
            }}
          >
            <label>
              Items
              <input
                name="maxItems"
                type="number"
                min="1"
                max="100"
                defaultValue={capacity.maxItems ?? 3}
              />
            </label>
            <label>
              Minutes
              <input
                name="maxMinutes"
                type="number"
                min="1"
                max="1440"
                defaultValue={capacity.maxMinutes ?? 90}
              />
            </label>
            <button type="submit" disabled={planning.savingCapacity}>
              Save
            </button>
          </form>
          {recoverableOverdue.length >= 2 && (
            <div className="connected-agenda-recovery">
              <strong>
                Gentle reset for {recoverableOverdue.length} overdue items
              </strong>
              <p>
                Each supported item saves separately. Confirmed items stay saved
                if another needs retry.
              </p>
              <div>
                <button
                  type="button"
                  disabled={planning.recovering}
                  onClick={() => void planning.recoverOverdue("keep-today")}
                >
                  Keep today
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={planning.recovering}
                  onClick={() => void planning.recoverOverdue("waiting")}
                >
                  Move to Waiting
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={planning.recovering}
                  onClick={() => void planning.recoverOverdue("discard")}
                >
                  No longer needed
                </button>
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const date = String(
                    new FormData(event.currentTarget).get("recoveryDate") ?? "",
                  );
                  void planning.recoverOverdue("reschedule", date);
                }}
              >
                <label>
                  Move to date
                  <input
                    name="recoveryDate"
                    type="date"
                    min={todayDate}
                    required
                  />
                </label>
                <button
                  className="secondary"
                  type="submit"
                  disabled={planning.recovering}
                >
                  Move supported items
                </button>
              </form>
            </div>
          )}
          {planning.notice && <p role="status">{planning.notice}</p>}
        </section>
      )}
      {sourceProblems.length > 0 && (
        <aside className="connected-agenda-coverage" role="status">
          <strong>Your update is partial.</strong>
          <p>Available items are shown. These sources need attention:</p>
          <ul>
            {sourceProblems.map((source) => (
              <SourceNotice result={source} key={source.source} />
            ))}
          </ul>
          <button className="secondary" type="button" onClick={agenda.refresh}>
            Try sources again
          </button>
        </aside>
      )}

      {disabledSources.length > 0 && (
        <aside className="connected-agenda-disabled">
          Not included in this build:{" "}
          {disabledSources
            .map((source) => sourceLabels[source.source])
            .join(", ")}
          .
        </aside>
      )}

      {next ? (
        <section
          className="connected-agenda-section"
          aria-labelledby="agenda-next"
        >
          <div className="connected-agenda-heading">
            <div>
              <p className="eyebrow">NEXT</p>
              <h2 id="agenda-next">One thing to start</h2>
            </div>
            <span>
              {capacity.maxItems ?? "No"} items · {capacity.maxMinutes ?? "No"}{" "}
              min
            </span>
          </div>
          <AgendaCard
            item={next}
            timezone={agenda.context.timezone}
            action={action}
          />
        </section>
      ) : snapshot.allCaughtUpForToday ? (
        <section
          className="connected-agenda-empty"
          aria-labelledby="agenda-clear"
        >
          <CalendarClock aria-hidden="true" />
          <div>
            <h2 id="agenda-clear">You’re caught up for today.</h2>
            <p>No open or overdue items were found across enabled sources.</p>
          </div>
          <Link to="/add">Capture something</Link>
        </section>
      ) : (
        <section
          className="connected-agenda-empty"
          aria-labelledby="agenda-unknown"
        >
          <CalendarClock aria-hidden="true" />
          <div>
            <h2 id="agenda-unknown">No next item is available yet.</h2>
            <p>
              Your source coverage is incomplete, so nothing has been hidden as
              done.
            </p>
          </div>
        </section>
      )}

      {later.length > 0 && (
        <section
          className="connected-agenda-section"
          aria-labelledby="agenda-later"
        >
          <div className="connected-agenda-heading">
            <h2 id="agenda-later">Later</h2>
            <span>Outside the current focus slot</span>
          </div>
          <div className="connected-agenda-list">
            {later.map((item) => (
              <AgendaCard
                item={item}
                key={item.id}
                timezone={agenda.context!.timezone}
                action={action}
              />
            ))}
          </div>
        </section>
      )}

      {snapshot.comingUp.length > 0 && (
        <section
          className="connected-agenda-section"
          aria-labelledby="agenda-coming"
        >
          <div className="connected-agenda-heading">
            <h2 id="agenda-coming">Coming up</h2>
          </div>
          <div className="connected-agenda-list">
            {snapshot.comingUp.slice(0, 5).map((item) => (
              <AgendaCard
                item={item}
                key={item.id}
                timezone={agenda.context!.timezone}
                action={action}
              />
            ))}
          </div>
        </section>
      )}

      {waiting.length > 0 && (
        <section
          className="connected-agenda-section"
          aria-labelledby="agenda-waiting"
        >
          <div className="connected-agenda-heading">
            <h2 id="agenda-waiting">Waiting</h2>
            <span>{waiting.length} intentionally paused</span>
          </div>
          <ul className="connected-agenda-waiting">
            {waiting.map((item) => (
              <li key={item.id}>
                <strong>{displayTitle(item)}</strong>
                <span>{sourceLabels[item.source]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        className="connected-agenda-inbox"
        aria-labelledby="agenda-inbox"
      >
        <div>
          <p className="eyebrow">INBOX</p>
          <h2 id="agenda-inbox">Capture without sorting first</h2>
          <p>
            {scheduledInbox?.state === "loaded"
              ? `${scheduledInbox.items.length} scheduled Inbox ${scheduledInbox.items.length === 1 ? "item" : "items"} in this agenda.`
              : "Inbox coverage is not currently available."}
          </p>
        </div>
        <Link to="/add">Open Add</Link>
      </section>
    </div>
  );
}
