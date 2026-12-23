import { useRef, useState } from "react";
import type { LocalDemoValue } from "../lib/localDemo";
import {
  createLocalLunaPlanningService,
  type ConfirmedLocalLunaExecution,
  type LocalLunaPlanningDraft,
  type LocalLunaPlanningProposal,
  type LocalLunaPlanningService,
} from "../lib/localLunaPlanning";

type LocalLunaPlannerProps = {
  demo: LocalDemoValue;
};

type DraftPreset =
  "inbox" | "home" | "capacity" | "waiting" | "reminder" | "routine";

function proposalSummary(proposal: LocalLunaPlanningProposal): string {
  switch (proposal.draft.action) {
    case "inbox.capture":
    case "home.capture-task":
      return proposal.draft.title;
    case "today.update-capacity":
      return `${proposal.draft.capacity.maxItems ?? "No"} focus items and ${proposal.draft.capacity.maxMinutes ?? "no"} planned minutes`;
    case "today.recover-overdue":
      return `Move ${proposal.review.affectedItemCount} items to Waiting`;
    case "reminder.schedule":
      return "Show an in-app reminder now";
    case "routine.create":
      return `${proposal.draft.template.title}: ${proposal.draft.template.steps.map((step) => step.title).join(", ")}`;
    default:
      return "Unsupported local action";
  }
}

async function executeProposal(
  execution: ConfirmedLocalLunaExecution,
  demo: LocalDemoValue,
): Promise<void> {
  const { command, requestId } = execution;
  switch (command.kind) {
    case "capture":
      await demo.capture(command.command);
      return;
    case "capacity":
      demo.setDailyCapacity(command.command.capacity, requestId);
      return;
    case "recovery":
      demo.recoverPlanning(
        command.command.sourceKeys,
        command.command.action,
        requestId,
      );
      return;
    case "reminder":
      if (command.command.action === "schedule") {
        demo.scheduleReminder(
          command.command.sourceKey,
          requestId,
          command.command.dueAt,
        );
        return;
      }
      if (command.command.action === "snooze") {
        const minutes = Math.max(
          1,
          Math.ceil((Date.parse(command.command.dueAt) - Date.now()) / 60_000),
        );
        demo.snoozeReminder(
          command.command.reminderId,
          minutes,
          requestId,
          command.command.dueAt,
        );
        return;
      }
      demo.clearReminder(command.command.reminderId, requestId);
      return;
    case "routine-create":
      demo.createRoutine(
        command.command.template.title,
        command.command.template.steps.map((step) => step.title),
        requestId,
      );
      return;
    case "routine-run":
      if (command.command.action !== "complete-step") {
        throw new Error(
          "That routine action is not available in this preview.",
        );
      }
      demo.completeRoutineStep(
        command.command.runId,
        command.command.stepId,
        requestId,
      );
      return;
    case "routine-ensure-run":
      throw new Error("Creating future routine runs is not supported here.");
  }
}

export function LocalLunaPlanner({ demo }: LocalLunaPlannerProps) {
  const service = useRef<LocalLunaPlanningService | null>(null);
  if (!service.current) service.current = createLocalLunaPlanningService();
  const [title, setTitle] = useState("Review the weekly plan");
  const [shareHome, setShareHome] = useState(false);
  const [maxItems, setMaxItems] = useState(3);
  const [maxMinutes, setMaxMinutes] = useState(60);
  const [proposal, setProposal] = useState<LocalLunaPlanningProposal | null>(
    null,
  );
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const makeDraft = (preset: DraftPreset): LocalLunaPlanningDraft => {
    const base = { sensitivity: "standard" as const };
    if (preset === "inbox") {
      return {
        ...base,
        action: "inbox.capture",
        title,
        details: "Created from the reviewed local Luna planner.",
        visibility: "personal",
        date: null,
        time: null,
        timezone: demo.timezone,
        estimatedMinutes: null,
        assigneeId: null,
      };
    }
    if (preset === "home") {
      return {
        ...base,
        action: "home.capture-task",
        title,
        details: "Created from the reviewed local Luna planner.",
        date: demo.today,
        timezone: demo.timezone,
        assigneeId: null,
      };
    }
    if (preset === "capacity") {
      return {
        ...base,
        action: "today.update-capacity",
        capacity: { maxItems, maxMinutes },
      };
    }
    if (preset === "waiting") {
      const references = demo.planningReferences.filter(
        (reference) =>
          reference.source !== "health" &&
          reference.accessible &&
          reference.state === "open" &&
          reference.allowedRecoveryActions.includes("waiting"),
      );
      if (references.length < 2) {
        throw new Error(
          "At least two accessible, non-Health items are needed for this recovery proposal.",
        );
      }
      return {
        ...base,
        action: "today.recover-overdue",
        recoveryAction: "waiting",
        sourceKeys: references.slice(0, 3).map((reference) => reference.key),
        today: demo.today,
        visibility: "mixed",
      };
    }
    if (preset === "reminder") {
      const reference = demo.planningReferences.find(
        (candidate) =>
          candidate.source !== "health" &&
          candidate.accessible &&
          candidate.state === "open",
      );
      if (!reference) {
        throw new Error(
          "No accessible, non-Health item is available for a reminder.",
        );
      }
      return {
        ...base,
        action: "reminder.schedule",
        reminderId: `local-reminder:${reference.key}`,
        sourceKey: reference.key,
        dueAt: new Date().toISOString(),
        timezone: demo.timezone,
      };
    }
    const requestId = crypto.randomUUID();
    return {
      ...base,
      action: "routine.create",
      template: {
        id: `local-luna-routine:${requestId}`,
        version: 1,
        title: "Morning reset",
        timezone: demo.timezone,
        visibility: "personal",
        estimatedMinutes: 10,
        recurrence: { kind: "daily" },
        steps: [
          { id: `local-luna-step:${requestId}:1`, title: "Check calendar" },
          { id: `local-luna-step:${requestId}:2`, title: "Pack essentials" },
        ],
        archived: false,
      },
    };
  };

  const draft = (preset: DraftPreset) => {
    setMessage("");
    setError("");
    setReviewed(false);
    try {
      if (!title.trim() && (preset === "inbox" || preset === "home")) {
        throw new Error("Add a short title before drafting this capture.");
      }
      if (preset === "home" && !shareHome) {
        throw new Error("Confirm household sharing before drafting Home work.");
      }
      const created = service.current!.create({
        proposalId: crypto.randomUUID(),
        requestId: crypto.randomUUID(),
        draft: makeDraft(preset),
      });
      setProposal(created);
    } catch (caught) {
      setProposal(null);
      setError(
        caught instanceof Error
          ? caught.message
          : "This action is unavailable.",
      );
    }
  };

  const apply = async () => {
    if (!proposal || !reviewed) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const execution = service.current!.confirm(
        proposal.id,
        proposal.revision,
        { reviewed: true },
      );
      setProposal(service.current!.get(proposal.id));
      await executeProposal(execution, demo);
      setMessage(
        "Applied to this local demo session. Nothing was sent online.",
      );
    } catch (caught) {
      setProposal(service.current!.get(proposal.id));
      setError(
        caught instanceof Error ? caught.message : "The local action failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const revise = () => {
    if (!proposal) return;
    setMessage("");
    setError("");
    setReviewed(false);
    try {
      let draft = proposal.draft;
      if (
        draft.action === "inbox.capture" ||
        draft.action === "home.capture-task"
      ) {
        draft = { ...draft, title };
      } else if (draft.action === "today.update-capacity") {
        draft = { ...draft, capacity: { maxItems, maxMinutes } };
      }
      const revised = service.current!.revise(
        proposal.id,
        proposal.revision,
        draft,
      );
      setProposal(revised);
      setMessage("Proposal updated. Review the new revision before applying.");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The edit was not accepted.",
      );
    }
  };

  const reject = () => {
    setProposal(null);
    setReviewed(false);
    setError("");
    setMessage("Proposal rejected. Nothing changed.");
  };

  return (
    <details className="local-luna-planner">
      <summary aria-label="Plan with Luna local planner">
        <span>
          <strong>Plan with Luna</strong>
          <small>Local rules · no AI model</small>
        </span>
      </summary>
      <div className="local-luna-planner-body">
        <header>
          <h2>Review a local planning action</h2>
          <p>
            Choose a bounded action, review its destination and visibility, then
            confirm it. This preview uses deterministic local rules and session
            data only.
          </p>
        </header>

        <div className="local-luna-fields">
          <label>
            Capture title
            <input
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="local-luna-check">
            <input
              type="checkbox"
              checked={shareHome}
              onChange={(event) => setShareHome(event.target.checked)}
            />
            I understand that a Home task is shared with the household
          </label>
          <div className="local-luna-capacity" aria-label="Capacity preset">
            <label>
              Focus items
              <input
                type="number"
                min="0"
                max="100"
                value={maxItems}
                onChange={(event) => setMaxItems(Number(event.target.value))}
              />
            </label>
            <label>
              Planned minutes
              <input
                type="number"
                min="0"
                max="1440"
                value={maxMinutes}
                onChange={(event) => setMaxMinutes(Number(event.target.value))}
              />
            </label>
          </div>
        </div>

        <div className="local-luna-presets" aria-label="Local action presets">
          <button type="button" onClick={() => draft("inbox")}>
            Draft personal Inbox capture
          </button>
          <button
            type="button"
            disabled={!shareHome}
            onClick={() => draft("home")}
          >
            Draft shared Home task
          </button>
          <button type="button" onClick={() => draft("capacity")}>
            Draft capacity change
          </button>
          <button type="button" onClick={() => draft("waiting")}>
            Draft multi-item Waiting reset
          </button>
          <button type="button" onClick={() => draft("reminder")}>
            Draft reminder due now
          </button>
          <button type="button" onClick={() => draft("routine")}>
            Draft daily routine
          </button>
        </div>

        <p className="local-luna-boundary">
          Health content and unsupported or destructive actions are blocked in
          this planner.
        </p>

        {proposal ? (
          <section
            className="local-luna-review"
            aria-label="Luna action review"
          >
            <div>
              <span className="eyebrow">Review before applying</span>
              <h3>{proposalSummary(proposal)}</h3>
            </div>
            <dl>
              <div>
                <dt>Destination</dt>
                <dd>{proposal.review.destination}</dd>
              </div>
              <div>
                <dt>Visibility</dt>
                <dd>{proposal.review.visibility}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{proposal.review.date ?? "Not set"}</dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>{proposal.review.time ?? "Not set"}</dd>
              </div>
              <div>
                <dt>Affected</dt>
                <dd>{proposal.review.affectedItemCount}</dd>
              </div>
              <div>
                <dt>Revision</dt>
                <dd>{proposal.revision}</dd>
              </div>
            </dl>
            <label className="local-luna-check">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I reviewed this exact local action
            </label>
            <div className="local-luna-review-actions">
              <button type="button" className="secondary" onClick={revise}>
                Save edited proposal
              </button>
              <button type="button" className="secondary" onClick={reject}>
                Reject proposal
              </button>
              <button
                type="button"
                className="local-luna-apply"
                disabled={!reviewed || busy}
                onClick={() => void apply()}
              >
                {busy
                  ? "Applying…"
                  : error
                    ? "Retry exact action"
                    : "Apply locally"}
              </button>
            </div>
          </section>
        ) : null}

        {message ? <p role="status">{message}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </details>
  );
}
