import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, Timer } from "lucide-react";
import {
  clockText,
  intervalState,
  type IntervalSettings,
} from "../../lib/fitness";

export function FitnessTimer({
  onLog,
  autoStart = false,
  initialMode = "stopwatch",
  onDiscard,
  onStatusChange,
}: {
  onLog?: (minutes: number, seconds: number) => void;
  autoStart?: boolean;
  initialMode?: "stopwatch" | "intervals";
  onDiscard?: () => void;
  onStatusChange?: (status: "running" | "paused") => void;
}) {
  const [mode, setMode] = useState<"stopwatch" | "intervals">(initialMode);
  const [settings, setSettings] = useState<IntervalSettings>({
    work: 40,
    rest: 20,
    rounds: 6,
  });
  const [bank, setBank] = useState(0);
  const [started, setStarted] = useState<number | null>(() =>
    autoStart ? Date.now() : null,
  );
  const [now, setNow] = useState(Date.now());
  const elapsed =
    bank + (started === null ? 0 : Math.max(0, now - started) / 1000);
  const valid =
    Number.isInteger(settings.work) &&
    settings.work >= 1 &&
    settings.work <= 3600 &&
    Number.isInteger(settings.rest) &&
    settings.rest >= 0 &&
    settings.rest <= 3600 &&
    Number.isInteger(settings.rounds) &&
    settings.rounds >= 1 &&
    settings.rounds <= 100 &&
    settings.rounds * settings.work + (settings.rounds - 1) * settings.rest <=
      86400;
  const interval = valid
    ? intervalState(elapsed, settings)
    : { phase: "Ready", round: 1, remaining: 0, total: 0 };
  const complete =
    mode === "intervals" && valid && interval.phase === "Complete";
  const seconds =
    mode === "intervals" ? Math.min(elapsed, interval.total) : elapsed;
  const limitReached = seconds >= 86400;
  useEffect(() => {
    if (started === null) return;
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [started]);
  useEffect(() => {
    onStatusChange?.(started === null ? "paused" : "running");
  }, [started, onStatusChange]);
  useEffect(() => {
    if ((complete || limitReached) && started !== null) {
      setBank(Math.min(86400, mode === "intervals" ? interval.total : elapsed));
      setStarted(null);
    }
  }, [complete, limitReached, interval.total, started, mode, elapsed]);
  function reset() {
    if (
      (seconds > 0 || started !== null) &&
      !window.confirm("Discard this unlogged timer session?")
    )
      return;
    if (onDiscard) {
      onDiscard();
      return;
    }
    setBank(0);
    setStarted(null);
    setNow(Date.now());
  }
  return (
    <section className="fitness-timer" aria-label="Workout timer">
      <div className="fitness-timer-modes" aria-label="Timer mode">
        {(["stopwatch", "intervals"] as const).map((item) => (
          <button
            key={item}
            aria-pressed={mode === item}
            disabled={started !== null || bank > 0}
            onClick={() => setMode(item)}
          >
            {item === "stopwatch" ? "Stopwatch" : "Intervals"}
          </button>
        ))}
      </div>
      <Timer aria-hidden="true" size={28} />
      <p className="eyebrow" role="status">
        {mode === "stopwatch"
          ? started === null
            ? bank > 0
              ? "SESSION PAUSED"
              : "READY WHEN YOU ARE"
            : "SESSION RUNNING"
          : `${interval.phase} · Round ${interval.round} of ${settings.rounds}`}
      </p>
      <div
        className="fitness-clock"
        role="timer"
        aria-label={
          mode === "stopwatch" ? "Elapsed time" : "Time remaining in interval"
        }
      >
        {clockText(mode === "stopwatch" ? seconds : interval.remaining)}
      </div>
      <p className="fitness-muted">
        {mode === "stopwatch"
          ? "Your pace. Your session."
          : `${clockText(seconds)} elapsed · ${clockText(interval.total)} total`}
      </p>
      {mode === "intervals" && (
        <fieldset
          className="fitness-interval-inputs"
          disabled={started !== null || bank > 0}
        >
          <legend className="sr-only">Interval settings</legend>
          <label>
            Work (seconds)
            <input
              type="number"
              min="1"
              max="3600"
              step="1"
              value={settings.work}
              onChange={(e) =>
                setSettings({ ...settings, work: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Rest (seconds)
            <input
              type="number"
              min="0"
              max="3600"
              step="1"
              value={settings.rest}
              onChange={(e) =>
                setSettings({ ...settings, rest: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Rounds
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={settings.rounds}
              onChange={(e) =>
                setSettings({ ...settings, rounds: Number(e.target.value) })
              }
            />
          </label>
        </fieldset>
      )}
      {!valid && mode === "intervals" && (
        <p role="alert">
          Use 1–3,600 work seconds, 0–3,600 rest seconds, and 1–100 rounds,
          totaling no more than 24 hours.
        </p>
      )}
      <div className="fitness-actions fitness-timer-actions">
        <button
          className="primary"
          disabled={
            complete || limitReached || (mode === "intervals" && !valid)
          }
          onClick={() => {
            const time = Date.now();
            if (started !== null) {
              setBank(
                Math.min(
                  mode === "intervals" ? interval.total : 86400,
                  bank + Math.max(0, time - started) / 1000,
                ),
              );
              setStarted(null);
            } else {
              setNow(time);
              setStarted(time);
            }
          }}
        >
          {started !== null ? <Pause size={18} /> : <Play size={18} />}
          {complete || limitReached
            ? "Complete"
            : started !== null
              ? "Pause"
              : bank > 0
                ? "Resume"
                : "Start"}
        </button>
        <button onClick={reset}>
          <RotateCcw size={18} />
          {onDiscard ? "Discard session" : "Reset"}
        </button>
        {onLog && (seconds >= 1 || started !== null) && (
          <button
            onClick={() => {
              const actual = Math.min(
                86400,
                bank +
                  (started === null
                    ? 0
                    : Math.max(0, Date.now() - started) / 1000),
              );
              const duration =
                mode === "intervals"
                  ? Math.min(actual, interval.total)
                  : actual;
              setBank(duration);
              setStarted(null);
              onLog(
                Math.min(1440, Math.max(1, Math.round(duration / 60))),
                duration,
              );
            }}
          >
            Finish & log
          </button>
        )}
      </div>
      {limitReached && (
        <p role="status">
          The 24-hour session limit is reached. Finish and log this session.
        </p>
      )}
      <p className="fitness-timer-note">
        The timer stays active across Fitness views. Leaving Fitness or
        reloading resets it. Keep this screen open for interval cues; no
        background alarm is sent.
      </p>
    </section>
  );
}
