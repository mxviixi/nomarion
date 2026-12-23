import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type {
  CaptureCommand,
  CaptureDestination,
  CaptureReceipt,
  CaptureVisibility,
} from "../lib/capture";
import { useNoteNavigation } from "../lib/noteNavigation";
import "./LifeCapture.css";

export type LifeCaptureMember = {
  id: string;
  name: string;
};

export type LifeCaptureProps = {
  submit: (command: CaptureCommand) => Promise<CaptureReceipt>;
  supports: (destination: CaptureDestination) => boolean;
  timezone: string;
  householdLabel?: string;
  members?: readonly LifeCaptureMember[];
  heading?: string;
  onSaved?: (receipt: CaptureReceipt) => void;
  onCancel?: () => void;
  confirmAbandon?: (message: string) => boolean;
  createRequestId?: () => string;
};

type CaptureStatus = "idle" | "saving" | "retrying" | "failed" | "saved";

type DestinationChoice = {
  value: CaptureDestination;
  label: string;
  scope: string;
  intentionallyUnavailable?: boolean;
};

const destinationChoices: readonly DestinationChoice[] = [
  { value: "inbox", label: "Personal Inbox", scope: "Only you" },
  {
    value: "home-task",
    label: "Shared Home task",
    scope: "Your household",
  },
  { value: "note", label: "Household note", scope: "Your household" },
  { value: "fitness-plan", label: "Personal Fitness", scope: "Only you" },
  {
    value: "health-appointment",
    label: "Health",
    scope: "Unavailable in this release",
    intentionallyUnavailable: true,
  },
  {
    value: "travel-item",
    label: "Travel",
    scope: "Unavailable in this release",
    intentionallyUnavailable: true,
  },
];

const abandonMessage =
  "Discard this capture draft? Your unsaved information will be lost.";

function defaultRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

function visibilityFor(destination: CaptureDestination): CaptureVisibility {
  return destination === "home-task" || destination === "note"
    ? "household"
    : "personal";
}

function supportsDate(destination: CaptureDestination) {
  return (
    destination === "inbox" ||
    destination === "home-task" ||
    destination === "fitness-plan"
  );
}

function supportsTime(destination: CaptureDestination) {
  return destination === "inbox";
}

function supportsEstimate(destination: CaptureDestination) {
  return destination === "inbox" || destination === "fitness-plan";
}

function supportsAssignee(destination: CaptureDestination) {
  return destination === "home-task";
}

export function LifeCapture({
  submit,
  supports,
  timezone,
  householdLabel = "your household",
  members = [],
  heading = "Capture what matters",
  onSaved,
  onCancel,
  confirmAbandon = (message) => window.confirm(message),
  createRequestId = defaultRequestId,
}: LifeCaptureProps) {
  const headingId = useId();
  const [requestId, setRequestId] = useState(createRequestId);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [destination, setDestination] = useState<CaptureDestination>("inbox");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [estimate, setEstimate] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [frozenCommand, setFrozenCommand] =
    useState<Readonly<CaptureCommand> | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const focusTitleAfterEditRef = useRef(false);
  const protectedDraftRef = useRef(false);
  const flushProtectedDraftRef = useRef<() => Promise<boolean>>(
    async () => true,
  );
  const guard = useNoteNavigation();

  const locked =
    status === "saving" || status === "retrying" || status === "failed";
  const selectedChoice = destinationChoices.find(
    (choice) => choice.value === destination,
  )!;
  const destinationAvailable =
    !selectedChoice.intentionallyUnavailable && supports(destination);
  const visibility = visibilityFor(destination);
  const isDirty =
    title.length > 0 ||
    details.length > 0 ||
    destination !== "inbox" ||
    date.length > 0 ||
    time.length > 0 ||
    estimate.length > 0 ||
    assigneeId.length > 0 ||
    frozenCommand !== null;
  protectedDraftRef.current = isDirty && status !== "saved";

  useEffect(
    () =>
      guard.register({
        dirty: () => protectedDraftRef.current,
        flush: () => flushProtectedDraftRef.current(),
        discard: () => {
          protectedDraftRef.current = false;
        },
      }),
    [guard.register],
  );

  useEffect(() => {
    if (!isDirty || status === "saved") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty, status]);

  useEffect(() => {
    if (status === "failed") retryRef.current?.focus();
    if (status === "saved") titleRef.current?.focus();
    if (status === "idle" && focusTitleAfterEditRef.current) {
      focusTitleAfterEditRef.current = false;
      titleRef.current?.focus();
    }
  }, [status]);

  const review = useMemo(() => {
    if (!destinationAvailable) {
      return `${selectedChoice.label} is unavailable in this release.`;
    }
    if (visibility === "household") {
      return `${selectedChoice.label} · Shared with ${householdLabel}`;
    }
    return `${selectedChoice.label} · Only you`;
  }, [destinationAvailable, householdLabel, selectedChoice, visibility]);

  function markEdited() {
    if (status === "saved") setStatus("idle");
  }

  function buildCommand(): Readonly<CaptureCommand> {
    return Object.freeze({
      requestId,
      title: title.trim(),
      details: details.trim(),
      destination,
      visibility,
      date: supportsDate(destination) && date ? date : null,
      time: supportsTime(destination) && time ? time : null,
      timezone,
      estimatedMinutes:
        supportsEstimate(destination) && estimate ? Number(estimate) : null,
      assigneeId:
        supportsAssignee(destination) && assigneeId ? assigneeId : null,
      destinationConfirmed: true,
      visibilityConfirmed: visibility === "household",
    });
  }

  function resetAfterSave() {
    protectedDraftRef.current = false;
    setRequestId(createRequestId());
    setTitle("");
    setDetails("");
    setDestination("inbox");
    setDate("");
    setTime("");
    setEstimate("");
    setAssigneeId("");
    setFrozenCommand(null);
  }

  function discardDraft() {
    protectedDraftRef.current = false;
    setRequestId(createRequestId());
    setTitle("");
    setDetails("");
    setDestination("inbox");
    setDate("");
    setTime("");
    setEstimate("");
    setAssigneeId("");
    setFrozenCommand(null);
    setStatus("idle");
  }

  async function send(
    command: Readonly<CaptureCommand>,
    retrying: boolean,
  ): Promise<boolean> {
    setStatus(retrying ? "retrying" : "saving");
    let receipt: CaptureReceipt;
    try {
      receipt = await submit(command as CaptureCommand);
    } catch {
      setStatus("failed");
      return false;
    }
    resetAfterSave();
    setStatus("saved");
    onSaved?.(receipt);
    return true;
  }

  flushProtectedDraftRef.current = async () => {
    if (!protectedDraftRef.current) return true;
    if (status !== "failed" || !frozenCommand) return false;
    return send(frozenCommand, true);
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!destinationAvailable || !title.trim()) return;
    const command = frozenCommand ?? buildCommand();
    if (!frozenCommand) setFrozenCommand(command);
    void send(command, frozenCommand !== null);
  }

  function handleRetry() {
    if (frozenCommand) void send(frozenCommand, true);
  }

  function handleEditInstead() {
    focusTitleAfterEditRef.current = true;
    setFrozenCommand(null);
    setRequestId(createRequestId());
    setStatus("idle");
  }

  return (
    <section className="life-capture" aria-labelledby={headingId}>
      <div className="life-capture__heading">
        <div>
          <p className="life-capture__eyebrow">Quick capture</p>
          <h2 id={headingId}>{heading}</h2>
        </div>
        <p>Start with a title. Everything else is optional unless noted.</p>
      </div>

      <form onSubmit={handleSubmit}>
        <fieldset className="life-capture__fields" disabled={locked}>
          <label className="life-capture__field life-capture__field--wide">
            <span>What do you want to remember?</span>
            <input
              ref={titleRef}
              name="capture-title"
              type="text"
              value={title}
              required
              maxLength={160}
              autoComplete="off"
              onChange={(event) => {
                setTitle(event.target.value);
                markEdited();
              }}
            />
          </label>

          <label className="life-capture__field life-capture__field--wide">
            <span>
              Details <small>Optional</small>
            </span>
            <textarea
              name="capture-details"
              value={details}
              maxLength={5000}
              rows={3}
              onChange={(event) => {
                setDetails(event.target.value);
                markEdited();
              }}
            />
          </label>

          <fieldset className="life-capture__destinations">
            <legend>Destination and visibility</legend>
            <div className="life-capture__destination-grid">
              {destinationChoices.map((choice) => {
                const available =
                  !choice.intentionallyUnavailable && supports(choice.value);
                const scope =
                  choice.scope === "Your household"
                    ? `Shared with ${householdLabel}`
                    : choice.scope;
                return (
                  <label
                    className={
                      available
                        ? "life-capture__destination"
                        : "life-capture__destination is-unavailable"
                    }
                    key={choice.value}
                  >
                    <input
                      type="radio"
                      name="capture-destination"
                      value={choice.value}
                      checked={destination === choice.value}
                      disabled={!available}
                      onChange={() => {
                        setDestination(choice.value);
                        markEdited();
                      }}
                    />
                    <span>
                      <strong>{choice.label}</strong>
                      <small>
                        {available ? scope : "Unavailable in this release"}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {supportsDate(destination) && (
            <label className="life-capture__field">
              <span>
                Date {destination === "fitness-plan" ? "Required" : "Optional"}
              </span>
              <input
                type="date"
                name="capture-date"
                value={date}
                required={destination === "fitness-plan"}
                onChange={(event) => {
                  setDate(event.target.value);
                  if (!event.target.value) setTime("");
                  markEdited();
                }}
              />
            </label>
          )}

          {supportsTime(destination) && (
            <label className="life-capture__field">
              <span>
                Time <small>Optional</small>
              </span>
              <input
                type="time"
                name="capture-time"
                value={time}
                disabled={!date}
                onChange={(event) => {
                  setTime(event.target.value);
                  markEdited();
                }}
              />
              {!date && <small>Add a date before adding a time.</small>}
            </label>
          )}

          {supportsEstimate(destination) && (
            <label className="life-capture__field">
              <span>
                Estimate in minutes <small>Optional</small>
              </span>
              <input
                type="number"
                name="capture-estimate"
                value={estimate}
                min={1}
                max={1440}
                step={1}
                inputMode="numeric"
                onChange={(event) => {
                  setEstimate(event.target.value);
                  markEdited();
                }}
              />
            </label>
          )}

          {supportsAssignee(destination) && members.length > 0 && (
            <label className="life-capture__field">
              <span>
                Assignee <small>Optional</small>
              </span>
              <select
                name="capture-assignee"
                value={assigneeId}
                onChange={(event) => {
                  setAssigneeId(event.target.value);
                  markEdited();
                }}
              >
                <option value="">Unassigned</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>

        <div
          className={
            destinationAvailable
              ? "life-capture__review"
              : "life-capture__review is-unavailable"
          }
          role="region"
          aria-label="Capture destination review"
        >
          <strong>Review before saving</strong>
          <span>{review}</span>
        </div>

        <div
          className="life-capture__status"
          role={status === "failed" ? "alert" : "status"}
          aria-live={status === "failed" ? "assertive" : "polite"}
          aria-atomic="true"
        >
          {status === "saving" && "Saving…"}
          {status === "retrying" && "Retrying the same save…"}
          {status === "failed" &&
            "Save not confirmed. Your exact request and draft are preserved."}
          {status === "saved" && "Saved. Ready for another capture."}
        </div>

        <div className="life-capture__actions">
          {status === "failed" ? (
            <>
              <button
                ref={retryRef}
                type="button"
                disabled={!destinationAvailable}
                onClick={handleRetry}
              >
                Retry same save
              </button>
              <button
                type="button"
                className="is-secondary"
                onClick={handleEditInstead}
              >
                Edit instead
              </button>
            </>
          ) : (
            <button
              type="submit"
              disabled={
                !destinationAvailable ||
                status === "saving" ||
                status === "retrying"
              }
            >
              Save capture
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              className="is-secondary"
              disabled={status === "saving" || status === "retrying"}
              onClick={() => {
                if (isDirty && !confirmAbandon(abandonMessage)) return;
                discardDraft();
                onCancel();
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
