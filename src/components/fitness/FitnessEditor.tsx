import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { X } from "lucide-react";
import { localDate, type FitnessEntry } from "../../lib/fitness";

export function FitnessEditor({
  entry,
  busy,
  error,
  onSave,
  onClose,
  onRecover,
  onDraftChange,
  elapsedSeconds,
}: {
  entry: FitnessEntry;
  busy: boolean;
  error: string;
  onSave: (value: FitnessEntry) => void;
  onClose: () => void;
  onRecover?: (
    draft: FitnessEntry,
  ) => Promise<{ draft: FitnessEntry; latest?: FitnessEntry } | null>;
  onDraftChange?: (draft: FitnessEntry) => void;
  elapsedSeconds?: number;
}) {
  const [draft, setDraft] = useState(entry);
  const [recovering, setRecovering] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [latest, setLatest] = useState<FitnessEntry | undefined>();
  const [editGoalDetails, setEditGoalDetails] = useState(!entry.version);
  useEffect(() => {
    onDraftChange?.(draft);
  }, [draft, onDraftChange]);
  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(entry)) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [draft, entry]);
  const dialog = useRef<HTMLDialogElement>(null);
  const goal = draft.kind === "goal";
  const title = entry.version
    ? `Edit ${goal ? "goal" : draft.kind === "plan" ? "planned workout" : "workout"}`
    : goal
      ? "Set a goal"
      : draft.kind === "plan"
        ? "Plan a workout"
        : "Log a workout";
  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    Array.from(element?.querySelectorAll<HTMLInputElement>("input") ?? [])
      .find((input) => !input.closest("[hidden]"))
      ?.focus();
    return () => {
      element?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  function close() {
    if (
      !busy &&
      !recovering &&
      (onDraftChange ||
        JSON.stringify(draft) === JSON.stringify(entry) ||
        window.confirm("Discard your unsaved changes?"))
    )
      onClose();
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy && !recovering)
      onSave({ ...draft, title: draft.title.trim(), unit: draft.unit.trim() });
  }
  return (
    <dialog
      className="fitness-dialog"
      ref={dialog}
      aria-labelledby="fitness-editor-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="fitness-section-heading">
        <h2 id="fitness-editor-title">{title}</h2>
        <button
          aria-label="Close editor"
          disabled={busy || recovering}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <form onSubmit={submit}>
        {goal && !!entry.version && <p>{entry.title}</p>}
        <fieldset disabled={busy || recovering}>
          {goal && !!entry.version && (
            <button
              type="button"
              onClick={() => setEditGoalDetails(!editGoalDetails)}
            >
              {editGoalDetails ? "Hide goal details" : "Edit goal details"}
            </button>
          )}
          <div hidden={goal && !editGoalDetails}>
            <label>
              {goal ? "Goal" : "Workout name"}
              <input
                required
                maxLength={120}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder={
                  goal
                    ? "Move for 600 minutes this month"
                    : "Strength, a walk, or your own routine"
                }
              />
            </label>
            <div className="fitness-form-grid">
              <label>
                {goal
                  ? "Target date"
                  : draft.kind === "workout"
                    ? "Completed on"
                    : "Date"}
                <input
                  type="date"
                  required
                  min="1900-01-01"
                  max={draft.kind === "workout" ? localDate() : "2200-12-31"}
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              {!goal && (
                <label>
                  {draft.kind === "plan" ? "Planned minutes" : "Actual minutes"}
                  <input
                    type="number"
                    required
                    min="1"
                    max="1440"
                    step="1"
                    value={draft.minutes}
                    onChange={(e) =>
                      setDraft({ ...draft, minutes: Number(e.target.value) })
                    }
                  />
                </label>
              )}
            </div>
          </div>
          {elapsedSeconds !== undefined && (
            <p className="fitness-muted">
              {Math.floor(elapsedSeconds / 60)} min{" "}
              {Math.floor(elapsedSeconds % 60)} sec timed. Actual minutes are
              rounded and can be edited.
            </p>
          )}
          {goal && (
            <>
              <div className="fitness-form-grid">
                <label hidden={!editGoalDetails}>
                  Target
                  <input
                    type="number"
                    required
                    min="0.01"
                    max="1000000000"
                    step="0.01"
                    value={draft.target}
                    onChange={(e) =>
                      setDraft({ ...draft, target: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  Current progress
                  <input
                    type="number"
                    required
                    min="0"
                    max="1000000000"
                    step="0.01"
                    value={draft.current}
                    onChange={(e) =>
                      setDraft({ ...draft, current: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              <label hidden={!editGoalDetails}>
                Unit
                <input
                  required
                  maxLength={40}
                  value={draft.unit}
                  onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
                  placeholder="workouts, minutes, km…"
                />
              </label>
              <p className="fitness-muted">
                Choose a target you build toward. Update progress here as you
                go; workout logs do not change it automatically.
              </p>
            </>
          )}
          <details
            open={!!entry.details || (goal && editGoalDetails)}
            hidden={goal && !editGoalDetails}
          >
            <summary>{goal ? "Notes" : "Exercises & notes"}</summary>
            <label>
              {goal ? "Notes (optional)" : "Exercises & notes (optional)"}
              <textarea
                rows={5}
                maxLength={5000}
                value={draft.details}
                onChange={(e) =>
                  setDraft({ ...draft, details: e.target.value })
                }
                placeholder={
                  goal
                    ? "What will help you get there?"
                    : "Squats · 3 × 10\nPush-ups · 3 × 8\nEasy walk · 10 min"
                }
              />
            </label>
          </details>
        </fieldset>
        {error && (
          <p className="fitness-error" role="alert">
            {error}
          </p>
        )}
        {error && onRecover && (
          <button
            type="button"
            disabled={busy || recovering}
            onClick={async () => {
              setRecovering(true);
              try {
                const reconciled = await onRecover(draft);
                if (reconciled) {
                  setDraft(reconciled.draft);
                  setLatest(reconciled.latest);
                  setRecovery(
                    "Latest version loaded. Your draft is preserved. Review the fields, then save to apply your changes.",
                  );
                }
              } finally {
                setRecovering(false);
              }
            }}
          >
            {recovering ? "Checking latest…" : "Recover latest version"}
          </button>
        )}
        {recovery && <p role="status">{recovery}</p>}
        {latest && (
          <details open className="fitness-recovery">
            <summary>Currently saved version</summary>
            <p>
              {latest.title} · {latest.date}
            </p>
            <p>
              {latest.kind === "goal"
                ? `${latest.current} / ${latest.target} ${latest.unit}`
                : `${latest.minutes} minutes`}
            </p>
            {latest.details && (
              <p className="fitness-details">{latest.details}</p>
            )}
            <p>Your fields above will replace this version when you save.</p>
          </details>
        )}
        <div className="fitness-actions">
          <button
            className="primary"
            type="submit"
            disabled={
              busy || recovering || !draft.title.trim() || !draft.unit.trim()
            }
          >
            {busy
              ? "Saving…"
              : goal
                ? "Save goal"
                : draft.kind === "plan"
                  ? "Save plan"
                  : "Save workout"}
          </button>
          <button type="button" disabled={busy || recovering} onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
