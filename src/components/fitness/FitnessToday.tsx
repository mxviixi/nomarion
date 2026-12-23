import { Check, Play, Plus } from "lucide-react";
import {
  displayDate,
  localDate,
  newEntry,
  workoutFromPlan,
  type FitnessEntry,
} from "../../lib/fitness";

type Props = {
  entries: FitnessEntry[];
  busy: boolean;
  session: FitnessEntry | null;
  sessionStatus?: "running" | "paused";
  open: (entry: FitnessEntry) => void;
  start: (plan?: FitnessEntry, intervals?: boolean) => void;
  resume: () => void;
  plan: () => void;
};
export function FitnessToday({
  entries,
  busy,
  session,
  sessionStatus,
  open,
  start,
  resume,
  plan,
}: Props) {
  const today = localDate();
  const plans = entries.filter(
    (entry) => entry.kind === "plan" && entry.date === today,
  );
  const logs = entries.filter((entry) => entry.kind === "workout");
  const doneToday = logs.filter((entry) => entry.date === today);
  return (
    <section className="fitness-today" aria-label="Today’s fitness">
      <p className="eyebrow">
        {displayDate(today, { weekday: "long", month: "long", day: "numeric" })}
      </p>
      <h2>Today</h2>
      <div className="fitness-daily-actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => open(newEntry("workout"))}
        >
          <Plus size={18} />
          Log workout
        </button>
        <button disabled={busy} onClick={() => (session ? resume() : start())}>
          <Play size={18} />
          {session ? "Resume session" : "Start workout"}
        </button>
      </div>
      {session ? (
        <div className="fitness-active-session" role="status">
          <strong>{session.title || "Workout"}</strong>
          <span>
            {sessionStatus === "running" ? "Running" : "Paused"} · not logged
            yet
          </span>
        </div>
      ) : (
        <button
          className="fitness-text-action"
          disabled={busy}
          onClick={() => start(undefined, true)}
        >
          Set up intervals
        </button>
      )}
      <div className="fitness-section-heading">
        <h3>Today’s plan</h3>
        <button disabled={busy} onClick={plan}>
          Weekly plan
        </button>
      </div>
      {!plans.length && (
        <div className="fitness-today-empty">
          <p>No workout planned. Start or log any movement you do today.</p>
          <button disabled={busy} onClick={() => open(newEntry("plan", today))}>
            Plan a workout
          </button>
        </div>
      )}
      <div className="fitness-today-plans">
        {plans.map((entry) => {
          const logged = logs.find((log) => log.source_plan === entry.id);
          return (
            <article className="fitness-today-plan" key={entry.id}>
              <span className="fitness-session-meta">
                {logged ? (
                  <>
                    <Check size={16} />
                    Logged
                  </>
                ) : (
                  `${entry.minutes} min · Planned`
                )}
              </span>
              <h3>{entry.title}</h3>
              {entry.details && (
                <details>
                  <summary>Exercises & notes</summary>
                  <p className="fitness-details">{entry.details}</p>
                </details>
              )}
              <div className="fitness-actions">
                {logged ? (
                  <button disabled={busy} onClick={() => open(logged)}>
                    View workout
                  </button>
                ) : (
                  <>
                    <button
                      disabled={busy || !!session}
                      onClick={() => start(entry)}
                    >
                      <Play size={16} />
                      Start this workout
                    </button>
                    <button
                      disabled={busy || session?.source_plan === entry.id}
                      onClick={() => open(workoutFromPlan(entry))}
                    >
                      Already done? Log it
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {doneToday.length > 0 && (
        <section aria-label="Done today" className="fitness-done-today">
          <h3>Done today</h3>
          {doneToday.map((entry) => (
            <button key={entry.id} disabled={busy} onClick={() => open(entry)}>
              <span>
                <Check size={16} />
                {entry.title}
              </span>
              <span>{entry.minutes} min</span>
            </button>
          ))}
        </section>
      )}
    </section>
  );
}
