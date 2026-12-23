import {
  Check,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  History,
  Plus,
  Target,
} from "lucide-react";
import {
  addDays,
  displayDate,
  localDate,
  newEntry,
  weekStart,
  workoutFromPlan,
  repeatWorkout,
  type FitnessEntry,
} from "../../lib/fitness";
type RecordActions = {
  busy: boolean;
  open: (entry: FitnessEntry) => void;
  remove: (entry: FitnessEntry) => Promise<void>;
};

export function FitnessWeek({
  week,
  setWeek,
  entries,
  busy,
  open,
  remove,
}: RecordActions & {
  week: string;
  setWeek: (week: string) => void;
  entries: FitnessEntry[];
}) {
  const today = localDate();
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const plans = entries.filter(
    (entry) => entry.kind === "plan" && days.includes(entry.date),
  );
  const logs = entries.filter((entry) => entry.kind === "workout");
  const completedPlans = new Set(logs.map((log) => log.source_plan));
  const weeklyLogs = logs.filter((entry) => days.includes(entry.date));
  return (
    <section aria-label="Weekly workout plan">
      <div className="fitness-section-heading">
        <div>
          <p className="eyebrow">ONE WEEK AT A TIME</p>
          <h2>
            {displayDate(week)} –{" "}
            {displayDate(addDays(week, 6), {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </h2>
        </div>
        <div className="fitness-actions">
          <button
            aria-label="Previous week"
            onClick={() => setWeek(addDays(week, -7))}
          >
            <ChevronLeft size={18} />
          </button>
          <button onClick={() => setWeek(weekStart(today))}>This week</button>
          <button
            aria-label="Next week"
            onClick={() => setWeek(addDays(week, 7))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="fitness-summary">
        <div>
          <strong>{plans.length}</strong>
          <span>planned sessions</span>
        </div>
        <div>
          <strong>{weeklyLogs.length}</strong>
          <span>workouts logged</span>
        </div>
        <div>
          <strong>
            {weeklyLogs.reduce((sum, entry) => sum + entry.minutes, 0)}
            <small> min</small>
          </strong>
          <span>time moving</span>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() => open(newEntry("workout"))}
        >
          <Plus size={18} />
          Log workout
        </button>
      </div>
      {!plans.length && (
        <p className="fitness-week-hint">
          Start with one workout. Pick a day below to make it yours.
        </p>
      )}
      <div className="fitness-week">
        {days.map((day) => (
          <section
            className={`fitness-day ${day === today ? "is-today" : ""}`}
            key={day}
            aria-label={displayDate(day, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          >
            <header>
              <div>
                <span>{displayDate(day, { weekday: "short" })}</span>
                <strong>{new Date(`${day}T12:00:00`).getDate()}</strong>
              </div>
              {day === today && <small>Today</small>}
              <button
                aria-label={`Plan workout for ${displayDate(day)}`}
                disabled={busy}
                onClick={() => open(newEntry("plan", day))}
              >
                <Plus size={17} />
              </button>
            </header>
            {plans
              .filter((entry) => entry.date === day)
              .map((entry) => {
                const done = completedPlans.has(entry.id);
                return (
                  <article className="fitness-session" key={entry.id}>
                    <span className="fitness-session-meta">
                      {done ? (
                        <>
                          <Check size={14} />
                          Logged
                        </>
                      ) : (
                        `${entry.minutes} min`
                      )}
                    </span>
                    <h3>{entry.title}</h3>
                    {entry.details && (
                      <p className="fitness-session-details">{entry.details}</p>
                    )}
                    <div className="fitness-card-actions">
                      {!done && (
                        <button
                          disabled={busy}
                          onClick={() => open(workoutFromPlan(entry))}
                        >
                          Log workout
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() => open(repeatWorkout(entry))}
                      >
                        Repeat
                      </button>
                      <button
                        disabled={busy}
                        aria-label={`Edit ${entry.title}`}
                        onClick={() => open(entry)}
                      >
                        Edit
                      </button>
                      <button
                        disabled={busy}
                        aria-label={`Delete ${entry.title}`}
                        onClick={() => void remove(entry)}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            {!plans.some((entry) => entry.date === day) && (
              <button
                className="fitness-open-day"
                disabled={busy}
                onClick={() => open(newEntry("plan", day))}
              >
                <span>+ Plan workout</span>
              </button>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
export function FitnessHistory({
  entries,
  busy,
  open,
  remove,
}: RecordActions & { entries: FitnessEntry[] }) {
  const logs = entries
    .filter((entry) => entry.kind === "workout")
    .sort(
      (a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title),
    );
  return (
    <section aria-label="Workout history">
      <div className="fitness-section-heading">
        <div>
          <p className="eyebrow">EVERY SESSION COUNTS</p>
          <h2>Your workouts</h2>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() => open(newEntry("workout"))}
        >
          <Plus size={18} />
          Log workout
        </button>
      </div>
      {!logs.length ? (
        <Empty
          icon="history"
          title="Your first workout starts the story."
          description="Log a planned session or any workout you’ve already done."
        />
      ) : (
        <div className="fitness-record-list">
          {logs.map((entry) => (
            <article className="fitness-record" key={entry.id}>
              <div className="fitness-record-icon">
                <Dumbbell size={22} />
              </div>
              <div className="fitness-record-body">
                <span className="fitness-muted">
                  {displayDate(entry.date, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}{" "}
                  · {entry.minutes} min
                </span>
                <h3>{entry.title}</h3>
                {entry.details && (
                  <p className="fitness-details">{entry.details}</p>
                )}
              </div>
              <div className="fitness-card-actions">
                <button
                  disabled={busy}
                  onClick={() => open(repeatWorkout(entry))}
                >
                  Repeat
                </button>
                <button
                  disabled={busy}
                  aria-label={`Edit ${entry.title}`}
                  onClick={() => open(entry)}
                >
                  Edit
                </button>
                <button
                  disabled={busy}
                  aria-label={`Delete ${entry.title}`}
                  onClick={() => void remove(entry)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
export function FitnessGoals({
  entries,
  busy,
  open,
  remove,
}: RecordActions & { entries: FitnessEntry[] }) {
  const today = localDate();
  const goals = entries
    .filter((entry) => entry.kind === "goal")
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <section aria-label="Fitness goals">
      <div className="fitness-section-heading">
        <div>
          <p className="eyebrow">SOMETHING TO WORK TOWARD</p>
          <h2>Small steps. Real progress.</h2>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() => open(newEntry("goal", addDays(today, 30)))}
        >
          <Plus size={18} />
          Add goal
        </button>
      </div>
      {!goals.length ? (
        <Empty
          icon="goals"
          title="Give your effort a direction."
          description="Choose a target, a unit, and a date. Update your progress as you go."
        />
      ) : (
        <div className="fitness-goals">
          {goals.map((entry) => (
            <article className="fitness-goal" key={entry.id}>
              <span className="fitness-session-meta">
                {entry.current >= entry.target ? (
                  <>
                    <Check size={15} />
                    Achieved
                  </>
                ) : entry.date < today ? (
                  "Target date passed"
                ) : (
                  `By ${displayDate(entry.date, { month: "short", day: "numeric", year: "numeric" })}`
                )}
              </span>
              <h3>{entry.title}</h3>
              <p>
                <strong>{entry.current.toLocaleString()}</strong> /{" "}
                {entry.target.toLocaleString()} {entry.unit}
              </p>
              <progress
                aria-label={`${entry.title} progress`}
                value={Math.min(entry.current, entry.target)}
                max={entry.target}
              />
              {entry.details && (
                <p className="fitness-details">{entry.details}</p>
              )}
              <div className="fitness-card-actions">
                <button disabled={busy} onClick={() => open(entry)}>
                  Update progress
                </button>
                <button
                  disabled={busy}
                  aria-label={`Delete ${entry.title}`}
                  onClick={() => void remove(entry)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Empty({
  icon,
  title,
  description,
}: {
  icon: "history" | "goals";
  title: string;
  description: string;
}) {
  const Icon = icon === "history" ? History : Target;
  return (
    <div className="fitness-empty">
      <Icon size={32} />
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
