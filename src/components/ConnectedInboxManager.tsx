import { Check, Inbox, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  LifeInboxItem,
  LifeInboxState,
  LifeAssignee,
  LifePlanningContext,
  LifePlanningService,
  SaveInboxInput,
} from "../lib/lifePlanning";
import "./ConnectedInboxManager.css";

type InboxService = Pick<
  LifePlanningService,
  "listInbox" | "listAssignees" | "saveInbox" | "setInboxState" | "subscribe"
>;

type Draft = Pick<
  SaveInboxInput,
  | "title"
  | "details"
  | "visibility"
  | "date"
  | "time"
  | "estimatedMinutes"
  | "assigneeId"
> & { visibilityConfirmed: boolean };

function draftFor(item: LifeInboxItem): Draft {
  return {
    title: item.title,
    details: item.details,
    visibility: item.visibility,
    visibilityConfirmed: item.visibility === "household",
    date: item.date,
    time: item.time,
    estimatedMinutes: item.estimatedMinutes,
    assigneeId: item.assigneeId,
  };
}

function timingLabel(item: LifeInboxItem): string {
  if (!item.date) return "Unscheduled";
  if (!item.time) return `Scheduled ${item.date}`;
  return `Scheduled ${item.date} at ${item.time}`;
}

function InboxEditForm({
  item,
  draft,
  assignees,
  pending,
  change,
  save,
  cancel,
}: {
  item: LifeInboxItem;
  draft: Draft;
  assignees: LifeAssignee[];
  pending: boolean;
  change: (draft: Draft) => void;
  save: () => void;
  cancel: () => void;
}) {
  return (
    <form
      className="connected-inbox-manager__edit"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label>
        Title
        <input
          value={draft.title}
          onChange={(event) => change({ ...draft, title: event.target.value })}
        />
      </label>
      <label>
        Details
        <textarea
          value={draft.details}
          onChange={(event) =>
            change({ ...draft, details: event.target.value })
          }
        />
      </label>
      <div className="connected-inbox-manager__edit-row">
        <label>
          Date
          <input
            type="date"
            value={draft.date ?? ""}
            onChange={(event) =>
              change({
                ...draft,
                date: event.target.value || null,
                time: event.target.value ? draft.time : null,
              })
            }
          />
        </label>
        <label>
          Time
          <input
            type="time"
            disabled={!draft.date}
            value={draft.time ?? ""}
            onChange={(event) =>
              change({ ...draft, time: event.target.value || null })
            }
          />
        </label>
        <label>
          Minutes
          <input
            type="number"
            min="1"
            max="1440"
            value={draft.estimatedMinutes ?? ""}
            onChange={(event) =>
              change({
                ...draft,
                estimatedMinutes: event.target.value
                  ? Number(event.target.value)
                  : null,
              })
            }
          />
        </label>
      </div>
      <fieldset>
        <legend>Who can see this?</legend>
        {(["personal", "household"] as const).map((visibility) => (
          <label key={visibility}>
            <input
              type="radio"
              name={`visibility-${item.id}`}
              checked={draft.visibility === visibility}
              onChange={() =>
                change({
                  ...draft,
                  visibility,
                  visibilityConfirmed: false,
                  assigneeId:
                    visibility === "personal" ? null : draft.assigneeId,
                })
              }
            />{" "}
            {visibility === "personal" ? "Only you" : "Household"}
          </label>
        ))}
      </fieldset>
      {draft.visibility === "household" && (
        <>
          <label>
            <input
              type="checkbox"
              checked={draft.visibilityConfirmed}
              onChange={(event) =>
                change({ ...draft, visibilityConfirmed: event.target.checked })
              }
            />{" "}
            Confirm everyone in this household can see it
          </label>
          <label>
            Assign to
            <select
              value={draft.assigneeId ?? ""}
              onChange={(event) =>
                change({ ...draft, assigneeId: event.target.value || null })
              }
            >
              <option value="">Unassigned</option>
              {assignees.map((assignee) => (
                <option key={assignee.id} value={assignee.id}>
                  {assignee.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="connected-inbox-manager__actions">
        <button type="submit" disabled={pending}>
          Save changes
        </button>
        <button type="button" className="secondary" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ConnectedInboxManager({
  context,
  service,
  createRequestId,
}: {
  context: LifePlanningContext;
  service: InboxService;
  createRequestId: () => string;
}) {
  const [items, setItems] = useState<LifeInboxItem[]>([]);
  const [assignees, setAssignees] = useState<LifeAssignee[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [notice, setNotice] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const requests = useRef(new Map<string, string>());
  const generation = useRef(0);

  const load = useCallback(async () => {
    const request = ++generation.current;
    setStatus("loading");
    try {
      const [result, nextAssignees] = await Promise.all([
        service.listInbox(context),
        service.listAssignees(context),
      ]);
      if (request !== generation.current) return;
      setItems(
        result.filter(
          (item) => item.state === "open" || item.state === "waiting",
        ),
      );
      setAssignees(nextAssignees);
      setStatus("ready");
    } catch {
      if (request !== generation.current) return;
      setStatus("error");
    }
  }, [context.householdId, context.userId, context.viewerId, service]);

  useEffect(() => {
    // Clear before loading a new account or household so prior private titles
    // never remain visible while the next context resolves.
    setItems([]);
    setAssignees([]);
    setEditingId(null);
    setDraft(null);
    requests.current.clear();
    void load();
    const stop = service.subscribe(context, () => void load());
    return () => {
      generation.current += 1;
      stop();
    };
  }, [context.householdId, context.userId, context.viewerId, load, service]);

  const changeState = async (item: LifeInboxItem, state: LifeInboxState) => {
    const key = `${state}:${item.id}:${item.version}`;
    const requestId = requests.current.get(key) ?? createRequestId();
    requests.current.set(key, requestId);
    setPendingId(item.id);
    setNotice("");
    try {
      const saved = await service.setInboxState(context, requestId, {
        id: item.id,
        version: item.version,
        state,
      });
      requests.current.delete(key);
      setItems((current) =>
        state === "open" || state === "waiting"
          ? current.map((candidate) =>
              candidate.id === item.id ? saved : candidate,
            )
          : current.filter((candidate) => candidate.id !== item.id),
      );
      setNotice(
        state === "complete"
          ? "Inbox item completed."
          : state === "discarded"
            ? "Inbox item discarded."
            : state === "waiting"
              ? "Moved to waiting."
              : "Moved back to open.",
      );
    } catch {
      setNotice(
        "The change was not confirmed. Retry will reuse the same request.",
      );
    } finally {
      setPendingId(null);
    }
  };

  const saveEdit = async (item: LifeInboxItem) => {
    if (!draft) return;
    const input: SaveInboxInput = {
      id: item.id,
      version: item.version,
      title: draft.title.trim(),
      details: draft.details,
      visibility: draft.visibility,
      visibilityConfirmed: draft.visibilityConfirmed,
      date: draft.date,
      time: draft.date ? draft.time : null,
      timezone: item.timezone,
      estimatedMinutes: draft.estimatedMinutes,
      assigneeId: draft.visibility === "household" ? draft.assigneeId : null,
    };
    if (!input.title) {
      setNotice("A title is required.");
      return;
    }
    if (input.visibility === "household" && !input.visibilityConfirmed) {
      setNotice("Confirm household visibility before saving.");
      return;
    }
    const fingerprint = JSON.stringify(input);
    const key = `save:${item.id}:${item.version}:${fingerprint}`;
    const requestId = requests.current.get(key) ?? createRequestId();
    requests.current.set(key, requestId);
    setPendingId(item.id);
    setNotice("");
    try {
      const saved = await service.saveInbox(context, requestId, input);
      requests.current.delete(key);
      setItems((current) =>
        current.map((candidate) =>
          candidate.id === item.id ? saved : candidate,
        ),
      );
      setEditingId(null);
      setDraft(null);
      setNotice("Inbox item updated.");
    } catch {
      setNotice(
        "The update was not confirmed. Unchanged input will reuse the same request.",
      );
    } finally {
      setPendingId(null);
    }
  };

  return (
    <section
      className="connected-inbox-manager"
      aria-labelledby="connected-inbox-title"
    >
      <div className="connected-inbox-manager__heading">
        <div>
          <p className="eyebrow">INBOX</p>
          <h2 id="connected-inbox-title">Captured items</h2>
        </div>
        {status === "ready" && <span>{items.length} open</span>}
      </div>
      {status === "loading" && <p role="status">Loading Inbox…</p>}
      {status === "error" && (
        <div role="alert">
          <p>Inbox items could not be loaded.</p>
          <button
            className="secondary"
            type="button"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>
      )}
      {status === "ready" && items.length === 0 && (
        <div className="connected-inbox-manager__empty">
          <Inbox aria-hidden="true" />
          <p>Your Inbox is clear. New captures will appear here.</p>
        </div>
      )}
      {status === "ready" && items.length > 0 && (
        <ul className="connected-inbox-manager__list">
          {items.map((item) => (
            <li key={item.id}>
              {editingId === item.id && draft ? (
                <InboxEditForm
                  item={item}
                  draft={draft}
                  assignees={assignees}
                  pending={pendingId === item.id}
                  change={setDraft}
                  save={() => void saveEdit(item)}
                  cancel={() => {
                    setEditingId(null);
                    setDraft(null);
                  }}
                />
              ) : (
                <>
                  <div>
                    <strong>{item.title}</strong>
                    <span>
                      {item.visibility === "personal"
                        ? "Only you"
                        : "Household"}{" "}
                      · {timingLabel(item)}
                    </span>
                  </div>
                  <div className="connected-inbox-manager__actions">
                    <button
                      className="secondary"
                      type="button"
                      disabled={pendingId === item.id}
                      onClick={() => {
                        setEditingId(item.id);
                        setDraft(draftFor(item));
                      }}
                      aria-label={`Edit ${item.title}`}
                    >
                      <Pencil aria-hidden="true" /> Edit
                    </button>
                    <button
                      className="secondary"
                      type="button"
                      disabled={pendingId === item.id}
                      onClick={() =>
                        void changeState(
                          item,
                          item.state === "waiting" ? "open" : "waiting",
                        )
                      }
                      aria-label={`${item.state === "waiting" ? "Move to open" : "Move to waiting"} ${item.title}`}
                    >
                      {item.state === "waiting" ? "Open" : "Waiting"}
                    </button>
                    <button
                      type="button"
                      disabled={pendingId === item.id}
                      onClick={() => void changeState(item, "complete")}
                      aria-label={`Complete ${item.title}`}
                    >
                      <Check aria-hidden="true" /> Complete
                    </button>
                    <button
                      className="secondary"
                      type="button"
                      disabled={pendingId === item.id}
                      onClick={() => void changeState(item, "discarded")}
                      aria-label={`Discard ${item.title}`}
                    >
                      <Trash2 aria-hidden="true" /> Discard
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
