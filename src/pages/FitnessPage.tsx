import {
  FitnessWeek,
  FitnessHistory,
  FitnessGoals,
} from "../components/fitness/FitnessViews";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Dumbbell, History, Sun } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import { ThemeToggle } from "../components/ThemeToggle";
import { FitnessEditor } from "../components/fitness/FitnessEditor";
import { FitnessToday } from "../components/fitness/FitnessToday";
import { FitnessTimer } from "../components/fitness/FitnessTimer";
import { useOptionalLocalDemo } from "../lib/localDemo";
import {
  createFitnessPreview,
  fitnessError,
  fitnessService,
  localDate,
  newEntry,
  weekStart,
  workoutFromPlan,
  type FitnessEntry,
  type FitnessService,
} from "../lib/fitness";

type View = "today" | "week" | "progress" | "session";
const views = [
  { id: "today", name: "Today", icon: Sun },
  { id: "week", name: "Plan", icon: CalendarDays },
  { id: "progress", name: "Progress", icon: History },
] as const;
type Session = {
  entry: FitnessEntry;
  intervals: boolean;
  elapsed?: number;
  status: "running" | "paused";
};

export function FitnessPage() {
  const { current, loading, error } = useHouseholds();
  const { user } = useAuth();
  if (loading)
    return (
      <main>
        <p role="status">Opening Fitness…</p>
      </main>
    );
  if (!current || !user)
    return (
      <main>
        <p role="alert">{error || "Choose a household to open Fitness."}</p>
      </main>
    );
  return (
    <FitnessWorkspace
      key={`${user.id}:${current.id}`}
      household={current.id}
      service={fitnessService}
    />
  );
}
export function FitnessPreview() {
  const [service] = useState(createFitnessPreview);
  const demo = useOptionalLocalDemo();
  return (
    <>
      {!demo && (
        <div className="fitness-preview-bar">
          <Link to="/">← Nomarion</Link>
          <span>Fitness preview · changes reset when you leave or reload</span>
          <ThemeToggle compact />
        </div>
      )}
      <FitnessWorkspace household="preview" service={service} />
    </>
  );
}
export function FitnessWorkspace({
  household,
  service,
}: {
  household: string;
  service: FitnessService;
}) {
  const [entries, setEntries] = useState<FitnessEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<View>("today");
  const [progressView, setProgressView] = useState<"history" | "goals">(
    "history",
  );
  const [session, setSession] = useState<Session | null>(null);
  const [sessionDraft, setSessionDraft] = useState<FitnessEntry | null>(null);
  const [today, setToday] = useState(localDate);
  const rememberDraft = useCallback(
    (draft: FitnessEntry) => setSessionDraft(draft),
    [],
  );
  const updateSessionStatus = useCallback(
    (status: "running" | "paused") =>
      setSession((current) =>
        current && current.status !== status ? { ...current, status } : current,
      ),
    [],
  );
  const [week, setWeek] = useState(() => weekStart(localDate()));
  const [editor, setEditor] = useState<FitnessEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setLoadError("");
    try {
      const data = await service.load(household);
      if (generation.current === request) setEntries(data);
    } catch (cause) {
      if (generation.current === request) {
        setEntries([]);
        setLoadError(fitnessError(cause));
      }
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, [household, service]);
  useEffect(() => {
    void refresh();
    const actionUpdate = () => void refresh();
    window.addEventListener("nomarion-fitness-updated", actionUpdate);
    return () => {
      generation.current++;
      window.removeEventListener("nomarion-fitness-updated", actionUpdate);
    };
  }, [refresh]);
  useEffect(() => {
    const update = () => setToday(localDate());
    const interval = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    if (!session && !editor) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const leave = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !link ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      if (
        link.getAttribute("target") === "_blank" ||
        link.hasAttribute("download")
      )
        return;
      const destination = new URL(
        link.getAttribute("href")!,
        window.location.href,
      );
      if (destination.pathname === window.location.pathname) return;
      if (
        !window.confirm(
          "Leave Fitness and discard your unfinished session or edits?",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", leave, true);
    };
  }, [session, editor]);
  function start(plan?: FitnessEntry, intervals = false) {
    if (session) {
      setView("session");
      return;
    }
    const entry = plan
      ? { ...workoutFromPlan(plan), date: localDate() }
      : { ...newEntry("workout"), title: "Workout" };
    setSession({
      entry,
      intervals,
      status: intervals ? "paused" : "running",
    });
    setSessionDraft(null);
    setNotice("");
    setView("session");
  }
  async function recover(
    draft: FitnessEntry,
  ): Promise<{ draft: FitnessEntry; latest?: FitnessEntry } | null> {
    try {
      const latest = await service.load(household);
      setEntries(latest);
      const saved = latest.find((item) => item.id === draft.id);
      if (!saved && draft.version > 0) {
        setError(
          "This record was deleted. Copy your notes before closing; it cannot be updated.",
        );
        return null;
      }
      const source =
        draft.source_plan &&
        latest.some(
          (item) => item.id === draft.source_plan && item.kind === "plan",
        )
          ? draft.source_plan
          : null;
      setError("");
      return {
        draft: { ...draft, version: saved?.version ?? 0, source_plan: source },
        latest: saved,
      };
    } catch (cause) {
      setError(fitnessError(cause));
      return null;
    }
  }
  function open(entry: FitnessEntry) {
    if (
      !entry.version &&
      entry.source_plan &&
      entry.source_plan === session?.entry.source_plan &&
      entry.id !== session.entry.id
    ) {
      setView("session");
      return;
    }
    setError("");
    setNotice("");
    setEditor(entry);
  }
  async function save(entry: FitnessEntry) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await service.save(household, entry);
      setEntries((items) => [
        ...items.filter((item) => item.id !== saved.id),
        saved,
      ]);
      setEditor(null);
      setNotice(
        entry.kind === "workout"
          ? "Workout logged. Nice work."
          : entry.kind === "goal"
            ? "Goal saved."
            : "Workout planned.",
      );
      if (entry.kind === "plan") {
        setWeek(weekStart(entry.date));
        setView("week");
      }
      if (entry.kind === "goal") {
        setView("progress");
        setProgressView("goals");
      }
      if (entry.kind === "workout") {
        if (session?.entry.id === saved.id) {
          setSession(null);
          setSessionDraft(null);
        }
        setView("today");
      }
    } catch (cause) {
      setError(fitnessError(cause));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function remove(entry: FitnessEntry) {
    if (
      lock.current ||
      !window.confirm(
        `Delete “${entry.title}”?${entry.kind === "plan" ? " Logged workouts will stay in your history." : " This cannot be undone."}`,
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await service.remove(household, entry);
      setEntries((items) =>
        items
          .filter((item) => item.id !== entry.id)
          .map((item) =>
            item.source_plan === entry.id
              ? { ...item, source_plan: null }
              : item,
          ),
      );
      if (session?.entry.source_plan === entry.id) {
        setSession((current) =>
          current
            ? { ...current, entry: { ...current.entry, source_plan: null } }
            : null,
        );
        setSessionDraft((current) =>
          current ? { ...current, source_plan: null } : null,
        );
      }
      setNotice("Deleted.");
    } catch (cause) {
      setError(fitnessError(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const ready = !loading && !loadError;
  return (
    <main className="fitness-page">
      <header className="page-header fitness-header">
        <div>
          <p className="eyebrow">YOUR DAILY MOVEMENT</p>
          <h1>Fitness</h1>
        </div>
        <span className="fitness-private">
          <Dumbbell size={18} />
          Private to you
        </span>
      </header>
      <nav className="fitness-nav" aria-label="Fitness views">
        {views.map(({ id, name, icon: Icon }) => (
          <button
            key={id}
            aria-current={view === id ? "page" : undefined}
            onClick={() => setView(id)}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
      </nav>
      <div className="fitness-notice" role="status">
        {notice}
      </div>
      {loading && <p role="status">Loading your fitness records…</p>}
      {loadError && (
        <div className="fitness-error" role="alert">
          <p>{loadError}</p>
          <button onClick={() => void refresh()}>Try again</button>
        </div>
      )}
      {error && !editor && (
        <p className="fitness-error" role="alert">
          {error}
        </p>
      )}
      {ready && (
        <>
          {view === "today" && (
            <FitnessToday
              key={today}
              entries={entries}
              busy={busy}
              session={session?.entry ?? null}
              sessionStatus={session?.status}
              open={open}
              start={start}
              resume={() => setView("session")}
              plan={() => setView("week")}
            />
          )}
          {view === "week" && (
            <FitnessWeek
              week={week}
              setWeek={setWeek}
              entries={entries}
              busy={busy}
              open={open}
              remove={remove}
            />
          )}
          {view === "progress" && (
            <nav className="fitness-progress-nav" aria-label="Progress views">
              <button
                aria-pressed={progressView === "history"}
                onClick={() => setProgressView("history")}
              >
                History
              </button>
              <button
                aria-pressed={progressView === "goals"}
                onClick={() => setProgressView("goals")}
              >
                Goals
              </button>
            </nav>
          )}
          {view === "progress" && progressView === "history" && (
            <FitnessHistory
              entries={entries}
              busy={busy}
              open={open}
              remove={remove}
            />
          )}
          {view === "progress" && progressView === "goals" && (
            <FitnessGoals
              entries={entries}
              busy={busy}
              open={open}
              remove={remove}
            />
          )}
        </>
      )}
      {session && (
        <div hidden={view !== "session"} className="fitness-session-workspace">
          <button onClick={() => setView("today")}>← Today</button>
          <h2>{session.entry.title || "Workout"}</h2>
          {session.entry.details && (
            <details>
              <summary>Exercises & notes</summary>
              <p className="fitness-details">{session.entry.details}</p>
            </details>
          )}
          <FitnessTimer
            key={session.entry.id}
            autoStart={!session.intervals}
            initialMode={session.intervals ? "intervals" : "stopwatch"}
            onStatusChange={updateSessionStatus}
            onDiscard={() => {
              setSession(null);
              setSessionDraft(null);
              setView("today");
            }}
            onLog={
              ready
                ? (minutes, elapsed) => {
                    setSession((current) =>
                      current ? { ...current, elapsed } : null,
                    );
                    open({ ...(sessionDraft ?? session.entry), minutes });
                  }
                : undefined
            }
          />
          {!ready && <p>Load your records before logging this session.</p>}
        </div>
      )}
      {ready && (
        <footer className="fitness-footer">
          <span>
            Your fitness records are visible only to you in this household.
          </span>
          <button
            disabled={busy || !!editor}
            onClick={() => {
              setError("");
              void refresh();
            }}
          >
            Reload records
          </button>
        </footer>
      )}
      {editor && (
        <FitnessEditor
          key={editor.id}
          entry={editor}
          busy={busy}
          error={error}
          onRecover={recover}
          onDraftChange={
            session?.entry.id === editor.id ? rememberDraft : undefined
          }
          elapsedSeconds={
            session?.entry.id === editor.id ? session.elapsed : undefined
          }
          onSave={(entry) => void save(entry)}
          onClose={() => {
            setEditor(null);
            setError("");
          }}
        />
      )}
    </main>
  );
}
