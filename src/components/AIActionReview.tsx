import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Proposal } from "../../shared/ai/catalog";
import { FIELDS } from "../lib/finance";
import { post } from "../lib/ai/client";
import type { AITransport } from "./AIChat";

type ActionProposal = Proposal & {
  action_type?:
    | "finance.update_profile"
    | "fitness.create_workout"
    | "home.create_task"
    | "home.reschedule_task"
    | "notes.append_block"
    | "life.create_inbox"
    | "life.update_capacity";
  payload?: Record<string, unknown>;
  before_state?: Record<string, unknown> | null;
  revision?: number;
  review_required?: boolean;
  status?: "pending" | "applied" | "cancelled" | "expired";
  receipt?: Record<string, unknown> | null;
};

const ACTION_COPY = {
  "finance.update_profile": {
    title: "Update Finance profile",
    destination: "Finance · your profile, visible to your household",
  },
  "fitness.create_workout": {
    title: "Create workout",
    destination: "Fitness · your private history",
  },
  "home.create_task": {
    title: "Create home task",
    destination: "Home · shared with your household",
  },
  "home.reschedule_task": {
    title: "Reschedule home task",
    destination: "Home · shared with your household",
  },
  "notes.append_block": {
    title: "Add to note",
    destination: "Notes · shared with your household",
  },
  "life.create_inbox": {
    title: "Add Inbox item",
    destination: "Life · your personal Inbox",
  },
  "life.update_capacity": {
    title: "Update daily capacity",
    destination: "Life · your personal daily plan",
  },
} as const;

const FIELD_COPY: Record<string, { label: string; type?: string }> = {
  title: { label: "Title" },
  name: { label: "Name" },
  date: { label: "Date", type: "date" },
  scheduled_date: { label: "Scheduled date", type: "date" },
  scheduled_time: { label: "Scheduled time", type: "time" },
  due_date: { label: "Due date", type: "date" },
  kind: { label: "Block type" },
  location: { label: "Location" },
  instructions: { label: "Instructions" },
  minutes: { label: "Duration (minutes)", type: "number" },
  estimated_minutes: { label: "Estimated minutes", type: "number" },
  max_items: { label: "Maximum items", type: "number" },
  max_minutes: { label: "Maximum minutes", type: "number" },
  details: { label: "Details" },
  block: { label: "Text to add" },
  text: { label: "Text to add" },
};

function actionCopy(proposal: ActionProposal) {
  return proposal.action_type
    ? ACTION_COPY[proposal.action_type]
    : {
        title: "Update Finance profile",
        destination: "Finance · your profile, visible to your household",
      };
}

function editableEntries(proposal: ActionProposal) {
  if (!proposal.payload) return [];
  return Object.entries(proposal.payload).filter(
    ([key, value]) =>
      FIELD_COPY[key] &&
      (value === null ||
        typeof value === "string" ||
        typeof value === "number"),
  );
}

function proposalPayload(proposal: ActionProposal) {
  return proposal.payload ?? (proposal.plan ? { plan: proposal.plan } : {});
}

export function AIActionReview({
  proposal,
  busy,
  request,
  onRun,
  autoOpen = false,
  automaticActionsEnabled = false,
}: {
  proposal: ActionProposal;
  busy: boolean;
  request: AITransport;
  onRun: (operation: () => Promise<void>) => void;
  autoOpen?: boolean;
  automaticActionsEnabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState(() => proposalPayload(proposal));
  const [acknowledgedPayload, setAcknowledgedPayload] = useState(() =>
    proposalPayload(proposal),
  );
  const [skipReview, setSkipReview] = useState(false);
  const [localError, setLocalError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(proposal.revision ?? 1);
  const [retryLocked, setRetryLocked] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const approvedAttempt = useRef<{
    revision: number;
    skipReview: boolean;
  } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const copy = actionCopy(proposal);
  const applied = proposal.status === "applied" || !!proposal.applied_at;
  const expired =
    proposal.status === "expired" ||
    Date.parse(proposal.expires_at) <= Date.now();
  const finance =
    !proposal.action_type || proposal.action_type === "finance.update_profile";
  const alwaysReview = proposal.action_type?.startsWith("life.") ?? false;
  const fields = useMemo(
    () => editableEntries({ ...proposal, payload }),
    [payload, proposal],
  );

  useEffect(() => {
    setPayload(proposalPayload(proposal));
    setAcknowledgedPayload(proposalPayload(proposal));
    setRevision(proposal.revision ?? 1);
    requestId.current = crypto.randomUUID();
    approvedAttempt.current = null;
    setRetryLocked(false);
  }, [proposal.id, proposal.revision]);
  useEffect(() => {
    if (autoOpen && !applied && !expired) setOpen(true);
  }, [autoOpen, applied, expired]);
  useEffect(() => {
    if (open && !dialog.current?.open) {
      if (typeof dialog.current?.showModal === "function")
        dialog.current.showModal();
      else dialog.current?.setAttribute("open", "");
    }
    if (!open && dialog.current?.open) {
      if (typeof dialog.current.close === "function") dialog.current.close();
      else dialog.current.removeAttribute("open");
    }
  }, [open]);

  async function apply() {
    if (saving) return;
    setSaving(true);
    setLocalError("");
    try {
      let attempt = approvedAttempt.current;
      let currentRevision = attempt?.revision ?? revision;
      if (
        !attempt &&
        JSON.stringify(payload) !== JSON.stringify(acknowledgedPayload)
      ) {
        const updated = await request<ActionProposal>(
          `/ai/proposals/${proposal.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: currentRevision, payload }),
          },
        );
        currentRevision = updated.revision ?? currentRevision + 1;
        setRevision(currentRevision);
        setAcknowledgedPayload(payload);
      }
      if (!attempt) {
        attempt = { revision: currentRevision, skipReview };
        approvedAttempt.current = attempt;
      }
      setRetryLocked(true);
      const receipt = await request<{ status: string }>(
        `/ai/proposals/${proposal.id}/apply`,
        post({
          revision: attempt.revision,
          requestId: requestId.current,
          skipReview: attempt.skipReview,
        }),
      );
      if (receipt.status !== "applied")
        throw new Error(
          "The action has not been confirmed as saved. Try again.",
        );
      setOpen(false);
      const domain = proposal.action_type?.split(".")[0] ?? "finance";
      window.dispatchEvent(
        new CustomEvent("nomarion-action-applied", { detail: { domain } }),
      );
      window.dispatchEvent(new Event(`nomarion-${domain}-updated`));
      onRun(async () => {});
    } catch (cause) {
      setLocalError(
        cause instanceof Error
          ? cause.message
          : "This action could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function cancelAction() {
    if (saving) return;
    setSaving(true);
    setLocalError("");
    try {
      await request(`/ai/proposals/${proposal.id}/cancel`, post({ revision }));
      setOpen(false);
      onRun(async () => {});
    } catch (cause) {
      setLocalError(
        cause instanceof Error
          ? cause.message
          : "This action could not be cancelled.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (proposal.status === "cancelled") return null;
  return (
    <section className="ai-action-card" aria-label={copy.title}>
      <div>
        <span className={`ai-action-status ${applied ? "saved" : ""}`}>
          {applied ? "Saved" : "Ready for review"}
        </span>
        <strong>{copy.title}</strong>
        <small>{copy.destination}</small>
        {applied && finance && (
          <details className="ai-action-receipt">
            <summary>View saved changes</summary>
            <dl>
              {FIELDS.filter(
                (field) =>
                  proposal.plan?.[field.key] !==
                  proposal.before_plan?.[field.key],
              ).map((field) => (
                <div key={field.key}>
                  <dt>{field.label}</dt>
                  <dd>
                    {proposal.before_plan?.[field.key]?.toLocaleString()} →{" "}
                    {proposal.plan?.[field.key]?.toLocaleString()} {field.unit}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        {applied && !finance && fields.length > 0 && (
          <details className="ai-action-receipt">
            <summary>View saved details</summary>
            <dl>
              {fields.map(([key, value]) => (
                <div key={key}>
                  <dt>{FIELD_COPY[key].label}</dt>
                  <dd>{String(value)}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>
      {!applied && (
        <button
          ref={reviewButton}
          className="secondary"
          disabled={busy || expired}
          onClick={() => setOpen(true)}
        >
          {expired ? "Proposal expired" : "Review changes"}
        </button>
      )}
      <dialog
        ref={dialog}
        className="ai-action-dialog"
        aria-labelledby={`action-title-${proposal.id}`}
        onClose={() => {
          setOpen(false);
          reviewButton.current?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary",
            ),
          ).filter((element) => element.getClientRects().length > 0);
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header>
          <div>
            <p className="eyebrow">LUNA ACTION</p>
            <h2 id={`action-title-${proposal.id}`}>Review before Luna saves</h2>
          </div>
          <button
            className="secondary icon-button"
            aria-label="Close action review"
            onClick={() => setOpen(false)}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <p>
          Luna understood this action. Check the details and make any
          corrections.
        </p>
        <div className="ai-action-destination">
          <strong>{copy.title}</strong>
          <span>{copy.destination}</span>
        </div>
        {proposal.before_state &&
          Object.keys(proposal.before_state).length > 0 &&
          !finance && (
            <details className="ai-action-context">
              <summary>Current saved details</summary>
              <dl>
                {Object.entries(proposal.before_state)
                  .filter(
                    ([key, value]) =>
                      !key.endsWith("id") &&
                      !key.includes("version") &&
                      (typeof value === "string" || typeof value === "number"),
                  )
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt>{key.replaceAll("_", " ")}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
              </dl>
            </details>
          )}
        {finance ? (
          <fieldset>
            <legend>Proposed changes</legend>
            {FIELDS.filter(
              (field) =>
                proposal.plan?.[field.key] !==
                proposal.before_plan?.[field.key],
            ).map((field) => (
              <label key={field.key}>
                {field.label}{" "}
                <small>
                  Currently{" "}
                  {proposal.before_plan?.[field.key]?.toLocaleString()}{" "}
                  {field.unit}
                </small>
                <input
                  disabled={saving || retryLocked}
                  type="number"
                  value={Number(
                    (payload.plan as Record<string, number> | undefined)?.[
                      field.key
                    ] ??
                      proposal.plan?.[field.key] ??
                      0,
                  )}
                  onChange={(event) =>
                    setPayload((current) => ({
                      ...current,
                      plan: {
                        ...(current.plan as Record<string, number>),
                        [field.key]: Number(event.target.value),
                      },
                    }))
                  }
                />
              </label>
            ))}
          </fieldset>
        ) : (
          <fieldset>
            <legend>Action details</legend>
            {fields.map(([key, value]) => (
              <label key={key}>
                {FIELD_COPY[key].label}
                {key === "kind" ? (
                  <select
                    disabled={saving || retryLocked}
                    value={String(value ?? "text")}
                    onChange={(event) =>
                      setPayload((current) => ({
                        ...current,
                        kind: event.target.value,
                      }))
                    }
                  >
                    <option value="text">Text</option>
                    <option value="bullet">Bullet</option>
                    <option value="check">Checklist item</option>
                  </select>
                ) : key === "details" || key === "text" ? (
                  <textarea
                    disabled={saving || retryLocked}
                    value={String(value)}
                    onChange={(event) =>
                      setPayload((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  />
                ) : (
                  <input
                    type={FIELD_COPY[key].type ?? "text"}
                    value={String(value ?? "")}
                    min={FIELD_COPY[key].type === "number" ? 1 : undefined}
                    onChange={(event) =>
                      setPayload((current) => ({
                        ...current,
                        [key]:
                          FIELD_COPY[key].type === "number"
                            ? Number(event.target.value)
                            : event.target.value,
                      }))
                    }
                    required
                    disabled={saving || retryLocked}
                  />
                )}
              </label>
            ))}
          </fieldset>
        )}
        {!finance && !alwaysReview && automaticActionsEnabled && (
          <label className="ai-action-skip">
            <input
              type="checkbox"
              disabled={saving || retryLocked}
              checked={skipReview}
              onChange={(event) => setSkipReview(event.target.checked)}
            />
            <span>
              <strong>Don’t show this review for routine actions</strong>
              <small>
                You can turn reviews back on in Account settings. Finance and
                sensitive changes still require review.
              </small>
            </span>
          </label>
        )}
        {!finance && (alwaysReview || !automaticActionsEnabled) && (
          <p className="muted">Routine actions currently require review.</p>
        )}
        {localError && (
          <p className="notice" role="alert">
            {localError}
          </p>
        )}
        <footer>
          <button className="secondary" onClick={() => void cancelAction()}>
            Cancel action
          </button>
          <button className="secondary" onClick={() => setOpen(false)}>
            Keep for later
          </button>
          <button
            className="primary"
            disabled={busy || saving}
            onClick={() => void apply()}
          >
            {saving ? "Saving…" : "Confirm and save"}
          </button>
        </footer>
      </dialog>
    </section>
  );
}
