import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  History,
  MoreHorizontal,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type {
  Attachment,
  Conversation,
  Entitlements,
  Message,
  Proposal,
  Run,
} from "../../shared/ai/catalog";
import {
  AI_CATEGORIES,
  AI_CATEGORY_LABELS,
  type AICategory,
} from "../../shared/ai/catalog";
import { aiRequest, ERROR_TEXT, fileBase64, post } from "../lib/ai/client";
import { AIActionReview } from "./AIActionReview";
import { VoiceInputControl } from "./VoiceInputControl";

type ThreadData = {
  messages: Message[];
  proposals: Proposal[];
  attachments: Attachment[];
  run: Run | null;
  hasOlder?: boolean;
};
export type AITransport = typeof aiRequest;
const empty: ThreadData = {
  messages: [],
  proposals: [],
  attachments: [],
  run: null,
};
type Surface =
  | { kind: "none" }
  | { kind: "recent" }
  | { kind: "library" }
  | { kind: "options" }
  | { kind: "row"; conversation: Conversation; returnTo: "recent" | "library" }
  | {
      kind: "delete";
      conversation: Conversation;
      returnTo: "recent" | "library";
    };

const RECENT_COUNT = 8;

function activityText(value: string) {
  const days = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(value)) / 86400000),
  );
  if (days === 0) return "Active today";
  if (days === 1) return "Active yesterday";
  if (days < 7) return `Active ${days} days ago`;
  return `Active ${new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}
export function AIChat({
  household,
  householdName,
  focus = "household",
  request = aiRequest,
}: {
  household: string;
  householdName?: string;
  focus?: string;
  request?: AITransport;
}) {
  const [recentThreads, setRecentThreads] = useState<Conversation[]>([]);
  const [libraryThreads, setLibraryThreads] = useState<Conversation[]>([]);
  const [selectedThread, setSelectedThread] = useState<Conversation | null>(
    null,
  );
  const [selected, setSelected] = useState("");
  const [data, setData] = useState<ThreadData>(empty);
  const [ent, setEnt] = useState<Entitlements | null>(null);
  const [model, setModel] = useState("gpt-5.6-luna");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [surface, setSurface] = useState<Surface>({ kind: "none" });
  const [recentQuery, setRecentQuery] = useState("");
  const [historyView, setHistoryView] = useState<"active" | "archived">(
    "active",
  );
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyCategory, setHistoryCategory] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyMore, setHistoryMore] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [wallet, setWallet] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [autoReviewId, setAutoReviewId] = useState("");
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [hasVoiceDraft, setHasVoiceDraft] = useState(false);
  const messageRef = useRef("");
  const voiceBase = useRef("");
  const knownProposalIds = useRef(new Set<string>());
  const proposalConversation = useRef("");
  const autoReviewArmed = useRef(false);
  const generation = useRef(0);
  const historyGeneration = useRef(0);
  const inFlight = useRef(false);
  const pendingRequest = useRef<{ fingerprint: string; id: string } | null>(
    null,
  );
  const compose = useRef<HTMLTextAreaElement>(null);
  const chatsButton = useRef<HTMLButtonElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const recentSurface = useRef<HTMLDivElement>(null);
  const libraryClose = useRef<HTMLButtonElement>(null);
  const surfaceInvoker = useRef<HTMLElement | null>(null);
  const [previousCategory, setPreviousCategory] = useState<{
    id: string;
    category: AICategory;
  } | null>(null);
  const active = data.run && ["pending", "running"].includes(data.run.state);
  const uncertain = data.run?.state === "uncertain";
  const thread = selectedThread;
  messageRef.current = message;
  const beginVoiceInput = useCallback(() => {
    voiceBase.current = messageRef.current;
    setHasVoiceDraft(true);
  }, []);
  const receiveVoiceTranscript = useCallback((transcript: string) => {
    const base = voiceBase.current;
    setMessage(
      transcript ? `${base}${base.trim() ? " " : ""}${transcript}` : base,
    );
  }, []);

  useEffect(() => {
    setHasVoiceDraft(false);
  }, [household, selected]);

  useEffect(() => {
    let alive = true;
    Promise.all([request<Entitlements>("/ai/entitlements"), loadRecent("")])
      .then(([nextEnt]) => {
        if (!alive) return;
        setEnt(nextEnt);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      generation.current++;
      historyGeneration.current++;
    };
  }, [household, request]); // filters deliberately reset with the household below
  useEffect(() => {
    setSelected("");
    setData(empty);
    setMessage("");
    setFiles([]);
    setSurface({ kind: "none" });
    setHistoryView("active");
    setHistoryQuery("");
    setRecentQuery("");
    setHistoryCategory("");
    setFavoritesOnly(false);
    setMoreFiltersOpen(false);
    setLibraryThreads([]);
    setSelectedThread(null);
    setRecentThreads([]);
    setAutoReviewId("");
    autoReviewArmed.current = false;
    knownProposalIds.current.clear();
    proposalConversation.current = "";
  }, [household]);
  useEffect(() => {
    if (surface.kind !== "library") return;
    const timer = setTimeout(() => void loadLibrary(false), 200);
    return () => clearTimeout(timer);
  }, [surface.kind, historyView, historyQuery, historyCategory, favoritesOnly]);
  useEffect(() => {
    if (surface.kind !== "recent") return;
    const timer = setTimeout(() => void loadRecent(recentQuery), 200);
    return () => clearTimeout(timer);
  }, [surface.kind, recentQuery]);
  useEffect(() => {
    if (surface.kind === "none") return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (surface.kind === "library") {
        setSurface({ kind: "recent" });
        requestAnimationFrame(() =>
          document.getElementById("ai-recent-search")?.focus(),
        );
        return;
      }
      if (surface.kind === "delete") {
        setSurface({
          kind: "row",
          conversation: surface.conversation,
          returnTo: surface.returnTo,
        });
        return;
      }
      if (surface.kind === "row") {
        const label = `Actions for ${surface.conversation.title}`;
        setSurface({ kind: surface.returnTo });
        requestAnimationFrame(() =>
          Array.from(document.querySelectorAll<HTMLElement>("[aria-label]"))
            .find((item) => item.getAttribute("aria-label") === label)
            ?.focus(),
        );
        return;
      }
      const invoker = surfaceInvoker.current;
      setSurface({ kind: "none" });
      requestAnimationFrame(() => invoker?.focus());
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [surface]);
  useEffect(() => {
    if (surface.kind !== "recent" && surface.kind !== "library") return;
    const dismiss = (event: PointerEvent) => {
      if (
        recentSurface.current?.contains(event.target as Node) ||
        chatsButton.current?.contains(event.target as Node)
      )
        return;
      setSurface({ kind: "none" });
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [surface.kind]);
  useEffect(() => {
    if (surface.kind === "library")
      requestAnimationFrame(() => libraryClose.current?.focus());
  }, [surface.kind]);
  async function loadRecent(query: string) {
    const currentGeneration = ++historyGeneration.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const params = new URLSearchParams({ household, view: "active" });
      if (query.trim()) params.set("q", query.trim());
      const next = await request<Conversation[]>(`/ai/conversations?${params}`);
      if (currentGeneration !== historyGeneration.current) return [];
      setRecentThreads(next.slice(0, RECENT_COUNT));
      return next.slice(0, RECENT_COUNT);
    } catch (nextError) {
      if (currentGeneration === historyGeneration.current)
        setHistoryError((nextError as Error).message);
      return [];
    } finally {
      if (currentGeneration === historyGeneration.current)
        setHistoryLoading(false);
    }
  }
  async function loadLibrary(append: boolean) {
    const currentGeneration = ++historyGeneration.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const params = new URLSearchParams({ household, view: historyView });
      if (historyQuery.trim()) params.set("q", historyQuery.trim());
      if (historyCategory) params.set("category", historyCategory);
      if (favoritesOnly) params.set("favorite", "true");
      if (append && libraryThreads.length) {
        const last = libraryThreads[libraryThreads.length - 1];
        params.set(
          "cursor",
          `${last.favorite ? "1" : "0"}|${last.last_activity_at}|${last.id}`,
        );
      }
      const next = await request<Conversation[]>(`/ai/conversations?${params}`);
      if (currentGeneration !== historyGeneration.current) return [];
      setLibraryThreads((current) => (append ? [...current, ...next] : next));
      setHistoryMore(next.length === 25);
      return next;
    } catch (nextError) {
      if (currentGeneration === historyGeneration.current)
        setHistoryError((nextError as Error).message);
      return [];
    } finally {
      if (currentGeneration === historyGeneration.current)
        setHistoryLoading(false);
    }
  }
  async function mutateConversation(
    id: string,
    action: string,
    category?: AICategory,
  ) {
    const updated = await request<Conversation>(
      `/ai/conversations/${id}/${action}`,
      post({ category }),
    );
    setRecentThreads((items) =>
      items.map((item) => (item.id === id ? updated : item)),
    );
    setLibraryThreads((items) =>
      items.map((item) => (item.id === id ? updated : item)),
    );
    if (selected === id) setSelectedThread(updated);
    setNotice(
      action === "archive"
        ? "Conversation archived."
        : action === "restore"
          ? "Conversation restored."
          : "Conversation updated.",
    );
    if (
      (action === "archive" && historyView === "active") ||
      (action === "restore" && historyView === "archived")
    ) {
      setLibraryThreads((items) => items.filter((item) => item.id !== id));
      if (action === "archive")
        setRecentThreads((items) => items.filter((item) => item.id !== id));
    }
  }
  async function loadOlderMessages() {
    const oldest = data.messages[0];
    if (!selected || !oldest) return;
    await act(async () => {
      const page = await request<ThreadData>(
        `/ai/conversations/${selected}?cursor=${encodeURIComponent(`${oldest.created_at}|${oldest.id}`)}`,
      );
      setData((current) => ({
        ...current,
        messages: [...page.messages, ...current.messages],
        hasOlder: page.hasOlder,
      }));
    });
  }
  useEffect(() => {
    const current = ++generation.current;
    if (!selected) return;
    let timer: ReturnType<typeof setTimeout>;
    if (proposalConversation.current !== selected) {
      proposalConversation.current = selected;
      knownProposalIds.current = new Set();
    }
    const refresh = async () => {
      try {
        const result = await request<ThreadData>(
          `/ai/conversations/${selected}`,
        );
        if (generation.current !== current) return;
        if (knownProposalIds.current.size === 0 && !autoReviewArmed.current) {
          result.proposals.forEach((proposal) =>
            knownProposalIds.current.add(proposal.id),
          );
        } else {
          const newlyObserved = result.proposals.filter(
            (proposal) => !knownProposalIds.current.has(proposal.id),
          );
          const fresh = result.proposals.find(
            (proposal) =>
              !knownProposalIds.current.has(proposal.id) &&
              proposal.status !== "applied" &&
              !!proposal.action_type,
          );
          result.proposals.forEach((proposal) =>
            knownProposalIds.current.add(proposal.id),
          );
          if (autoReviewArmed.current) {
            newlyObserved
              .filter((proposal) => proposal.status === "applied")
              .forEach((proposal) => {
                const domain = proposal.action_type?.split(".")[0];
                if (domain) {
                  window.dispatchEvent(
                    new CustomEvent("nomarion-action-applied", {
                      detail: { domain },
                    }),
                  );
                  window.dispatchEvent(new Event(`nomarion-${domain}-updated`));
                }
              });
            if (newlyObserved.some((proposal) => proposal.status === "applied"))
              autoReviewArmed.current = false;
          }
          if (fresh && autoReviewArmed.current) {
            setAutoReviewId(fresh.id);
            autoReviewArmed.current = false;
          }
        }
        setData(result);
        if (result.run && ["pending", "running"].includes(result.run.state))
          timer = setTimeout(refresh, 1500);
        else if (result.run?.state === "uncertain")
          timer = setTimeout(refresh, 15000);
        else {
          const next = await request<Entitlements>("/ai/entitlements");
          if (generation.current === current) setEnt(next);
        }
      } catch (e) {
        if (generation.current === current) setError((e as Error).message);
      }
    };
    void refresh();
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [selected, request, revision]);
  useEffect(() => {
    if (!compose.current) return;
    compose.current.style.height = "auto";
    compose.current.style.height = `${Math.min(compose.current.scrollHeight, 160)}px`;
  }, [message]);
  async function act(operation: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setRevision((v) => v + 1);
      inFlight.current = false;
    }
  }
  async function create() {
    const next = await request<Conversation>(
      "/ai/conversations",
      post({ household, focus }),
    );
    setRecentThreads((previous) => [next, ...previous].slice(0, RECENT_COUNT));
    setSelectedThread(next);
    setSelected(next.id);
    return next.id;
  }
  async function send() {
    const text = message.trim();
    if (!text || !ent?.enabled || voiceRecording) return;
    await act(async () => {
      const id = selected || (await create());
      for (const file of files) {
        await request(
          "/ai/attachments",
          post({
            conversation: id,
            name: file.name,
            mime:
              file.type ||
              (file.name.endsWith(".csv") ? "text/csv" : "text/plain"),
            base64: await fileBase64(file),
          }),
        );
        setFiles((previous) => previous.filter((f) => f !== file));
      }
      const fingerprint = JSON.stringify([id, text, model, wallet]);
      if (pendingRequest.current?.fingerprint !== fingerprint)
        pendingRequest.current = { fingerprint, id: crypto.randomUUID() };
      autoReviewArmed.current = true;
      await request(
        `/ai/conversations/${id}/runs`,
        post({
          message: text,
          model,
          useWallet: wallet,
          requestId: pendingRequest.current.id,
        }),
      );
      pendingRequest.current = null;
      setRecentThreads((previous) =>
        previous.map((t) =>
          t.id === id && t.title === "New conversation"
            ? { ...t, title: text.slice(0, 70) }
            : t,
        ),
      );
      setSelectedThread((previous) =>
        previous?.id === id && previous.title === "New conversation"
          ? { ...previous, title: text.slice(0, 70) }
          : previous,
      );
      setMessage("");
      setHasVoiceDraft(false);
      setFiles([]);
    });
  }
  const credits = (n: number) =>
    (n / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const openSurface = (next: Surface, invoker: HTMLElement) => {
    surfaceInvoker.current = invoker;
    setSurface(next);
  };
  const dismissSurface = () => {
    const invoker = surfaceInvoker.current;
    setSurface({ kind: "none" });
    requestAnimationFrame(() => invoker?.focus());
  };
  const selectConversation = (next: Conversation) => {
    autoReviewArmed.current = false;
    setAutoReviewId("");
    setSelected(next.id);
    setSelectedThread(next);
    setData(empty);
    setMessage("");
    setFiles([]);
    setSurface({ kind: "none" });
    requestAnimationFrame(() => compose.current?.focus());
  };
  const renderConversation = (
    conversation: Conversation,
    origin: "recent" | "library",
  ) => {
    const days = conversation.expires_at
      ? Math.ceil((Date.parse(conversation.expires_at) - Date.now()) / 86400000)
      : null;
    return (
      <li
        key={conversation.id}
        className={selected === conversation.id ? "selected" : ""}
      >
        <button
          className="ai-history-open"
          onClick={() => selectConversation(conversation)}
        >
          <span className="ai-conversation-title">
            <strong>{conversation.title}</strong>
            {conversation.favorite && (
              <Star size={14} fill="currentColor" aria-label="Favorite" />
            )}
          </span>
          <span>
            {AI_CATEGORY_LABELS[conversation.category]} ·{" "}
            {activityText(conversation.last_activity_at)}
            {conversation.matched_state && ` · ${conversation.matched_state}`}
          </span>
          {days !== null &&
            days >= 0 &&
            days <= 14 &&
            !conversation.favorite &&
            !conversation.archived_at && (
              <span className="ai-expiry">
                Expires in {days} day{days === 1 ? "" : "s"}
              </span>
            )}
        </button>
        <button
          className="secondary ai-row-menu-button"
          aria-label={`Actions for ${conversation.title}`}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation();
            openSurface(
              { kind: "row", conversation, returnTo: origin },
              event.currentTarget,
            );
          }}
        >
          <MoreHorizontal size={18} />
        </button>
      </li>
    );
  };
  return (
    <section className="ai-chat" aria-label="Household AI assistant">
      <header className="ai-header">
        <div className="ai-heading">
          <h2>Ask Luna</h2>
          {householdName && <span>{householdName}</span>}
        </div>
        <button
          ref={chatsButton}
          className="secondary ai-header-action"
          aria-label="Chats"
          aria-expanded={
            surface.kind === "recent" || surface.kind === "library"
          }
          aria-controls="ai-recent-conversations"
          onClick={(event) =>
            openSurface(
              surface.kind === "recent" ? { kind: "none" } : { kind: "recent" },
              event.currentTarget,
            )
          }
        >
          <History size={18} /> <span>Chats</span>
        </button>
        <button
          className="secondary"
          disabled={busy || loading}
          aria-label="New conversation"
          onClick={() => {
            autoReviewArmed.current = false;
            setAutoReviewId("");
            setSelected("");
            setData(empty);
            setMessage("");
            setFiles([]);
            setSelectedThread(null);
            setSurface({ kind: "none" });
            compose.current?.focus();
          }}
        >
          <Plus size={18} /> <span>New</span>
        </button>
        <button
          ref={optionsButton}
          className="secondary"
          aria-label="Assistant options"
          aria-expanded={surface.kind === "options"}
          aria-controls="ai-assistant-options"
          onClick={(event) =>
            openSurface(
              surface.kind === "options"
                ? { kind: "none" }
                : { kind: "options" },
              event.currentTarget,
            )
          }
        >
          <MoreHorizontal size={18} />
        </button>
      </header>
      {surface.kind === "recent" && (
        <div
          ref={recentSurface}
          id="ai-recent-conversations"
          className="ai-history ai-recent"
          role="dialog"
          aria-modal="false"
          aria-labelledby="ai-recent-title"
        >
          <div className="ai-surface-heading">
            <strong id="ai-recent-title">Chats</strong>
            <button
              className="secondary"
              aria-label="Close chats"
              autoFocus
              onClick={dismissSurface}
            >
              <X size={18} />
            </button>
          </div>
          <label className="ai-visually-hidden" htmlFor="ai-recent-search">
            Search recent conversations
          </label>
          <input
            id="ai-recent-search"
            type="search"
            value={recentQuery}
            onChange={(event) => setRecentQuery(event.target.value)}
            placeholder="Search conversations"
          />
          <div className="ai-recent-context">
            <span>Recent conversations</span>
          </div>
          <p className="ai-visually-hidden" role="status">
            {historyLoading
              ? "Loading conversations"
              : `${recentThreads.length} recent conversations shown`}
          </p>
          {historyError && (
            <p className="notice" role="alert">
              {historyError}
            </p>
          )}
          {recentThreads.length ? (
            <ul className="ai-history-list">
              {recentThreads.map((item) => renderConversation(item, "recent"))}
            </ul>
          ) : (
            <p>
              {historyLoading
                ? "Loading conversations…"
                : recentQuery
                  ? "No recent conversations match your search."
                  : "No recent conversations yet."}
            </p>
          )}
          <button
            className="secondary ai-view-all"
            onClick={() => {
              setSurface({ kind: "library" });
              setHistoryQuery(recentQuery);
            }}
          >
            Browse all conversations
          </button>
        </div>
      )}
      {surface.kind === "library" && (
        <section
          ref={recentSurface}
          id="ai-recent-conversations"
          className="ai-history ai-recent ai-library"
          role="dialog"
          aria-modal="false"
          aria-labelledby="ai-library-title"
        >
          <div className="ai-surface-heading ai-library-heading">
            <button
              ref={libraryClose}
              className="secondary"
              aria-label="Back to recent conversations"
              onClick={() => setSurface({ kind: "recent" })}
            >
              <ArrowLeft size={18} />
            </button>
            <h2 id="ai-library-title">All conversations</h2>
            <button
              className="secondary"
              aria-label="Close all conversations"
              onClick={dismissSurface}
            >
              <X size={18} />
            </button>
          </div>
          <label className="ai-visually-hidden" htmlFor="ai-library-search">
            Search conversations
          </label>
          <input
            id="ai-library-search"
            type="search"
            value={historyQuery}
            onChange={(event) => setHistoryQuery(event.target.value)}
            placeholder="Search conversations"
          />
          <div className="ai-library-controls">
            <label>
              <span className="ai-visually-hidden">Conversation status</span>
              <select
                aria-label="Conversation status"
                value={historyView}
                onChange={(event) =>
                  setHistoryView(event.target.value as "active" | "archived")
                }
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <button
              className="secondary"
              aria-expanded={moreFiltersOpen}
              onClick={() => setMoreFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={18} /> More filters
            </button>
          </div>
          {moreFiltersOpen && (
            <div className="ai-history-filters">
              <label>
                Category
                <select
                  value={historyCategory}
                  onChange={(event) => setHistoryCategory(event.target.value)}
                >
                  <option value="">All categories</option>
                  {AI_CATEGORIES.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ai-wallet">
                <input
                  type="checkbox"
                  checked={favoritesOnly}
                  onChange={(event) => setFavoritesOnly(event.target.checked)}
                />{" "}
                Favorites only
              </label>
            </div>
          )}
          <p className="ai-visually-hidden" role="status">
            {historyLoading
              ? "Loading conversations"
              : `${libraryThreads.length} conversations shown`}
          </p>
          {historyError && (
            <p className="notice" role="alert">
              {historyError}
            </p>
          )}
          {libraryThreads.length ? (
            <ul className="ai-history-list">
              {libraryThreads.map((item) =>
                renderConversation(item, "library"),
              )}
            </ul>
          ) : (
            <p>
              {historyLoading
                ? "Loading conversations…"
                : historyQuery
                  ? "No conversations match your search."
                  : `No ${historyView} conversations.`}
            </p>
          )}
          {previousCategory && (
            <button
              className="secondary"
              onClick={() => {
                const previous = previousCategory;
                setPreviousCategory(null);
                void act(() =>
                  mutateConversation(
                    previous.id,
                    "category",
                    previous.category,
                  ),
                );
              }}
            >
              Undo category change
            </button>
          )}
          {historyMore && (
            <button
              className="secondary"
              disabled={historyLoading}
              onClick={() => void loadLibrary(true)}
            >
              Load more
            </button>
          )}
        </section>
      )}
      {surface.kind === "options" && (
        <div
          id="ai-assistant-options"
          className="ai-options"
          role="dialog"
          aria-label="Assistant options"
        >
          <Link to="/ai/billing">Plan & usage</Link>
          {ent && (
            <p className="ai-context-note">
              {credits(Math.min(ent.weekly, ent.monthly))} included credits
              available · {credits(ent.wallet)} extra credits
            </p>
          )}
          <details>
            <summary>Context & privacy</summary>
            <p className="ai-context-note">
              Uses saved household information and your attachments.
              Conversations are private to you. Unsaved app drafts are not
              included. AI can make mistakes; review assumptions and proposed
              changes.
            </p>
          </details>
          {(ent?.billingEnabled || (ent?.wallet ?? 0) > 0) && (
            <label className="ai-wallet">
              <input
                type="checkbox"
                checked={wallet}
                disabled={busy || !!active}
                onChange={(e) => setWallet(e.target.checked)}
              />
              Use purchased credits when my included allowance runs out. No
              automatic purchase.
            </label>
          )}
        </div>
      )}
      {surface.kind === "row" &&
        (() => {
          const { conversation, returnTo } = surface;
          return (
            <div
              className="ai-row-menu"
              role="menu"
              aria-label={`Actions for ${conversation.title}`}
            >
              <strong>{conversation.title}</strong>
              <button
                role="menuitem"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await mutateConversation(conversation.id, "favorite");
                    setSurface({ kind: returnTo });
                  })
                }
              >
                <Star size={16} />{" "}
                {conversation.favorite ? "Unfavorite" : "Favorite"}
              </button>
              <button
                role="menuitem"
                className="secondary"
                disabled={
                  busy ||
                  (selected === conversation.id && (!!active || uncertain))
                }
                onClick={() =>
                  void act(async () => {
                    await mutateConversation(
                      conversation.id,
                      conversation.archived_at ? "restore" : "archive",
                    );
                    setSurface({ kind: returnTo });
                  })
                }
              >
                {conversation.archived_at ? (
                  <RotateCcw size={16} />
                ) : (
                  <Archive size={16} />
                )}{" "}
                {conversation.archived_at ? "Restore" : "Archive"}
              </button>
              <label>
                Category
                <select
                  aria-label={`Category for ${conversation.title}`}
                  value={conversation.category}
                  disabled={busy}
                  onChange={(event) => {
                    setPreviousCategory({
                      id: conversation.id,
                      category: conversation.category,
                    });
                    void act(async () => {
                      await mutateConversation(
                        conversation.id,
                        "category",
                        event.target.value as AICategory,
                      );
                      setSurface({ kind: returnTo });
                    });
                  }}
                >
                  {AI_CATEGORIES.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                role="menuitem"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await mutateConversation(conversation.id, "automatic");
                    setSurface({ kind: returnTo });
                  })
                }
              >
                <RotateCcw size={16} /> Categorize automatically
              </button>
              <button
                role="menuitem"
                className="secondary"
                disabled={
                  busy ||
                  (selected === conversation.id && (!!active || uncertain))
                }
                onClick={() =>
                  setSurface({ kind: "delete", conversation, returnTo })
                }
              >
                <Trash2 size={16} /> Delete
              </button>
              <button
                className="secondary"
                onClick={() => setSurface({ kind: returnTo })}
              >
                Back
              </button>
            </div>
          );
        })()}
      {surface.kind === "delete" && (
        <div className="ai-library-backdrop">
          <div
            className="ai-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ai-delete-title"
            aria-describedby="ai-delete-description"
          >
            <h2 id="ai-delete-title">Delete “{surface.conversation.title}”?</h2>
            <p id="ai-delete-description">
              This permanently deletes the conversation, its messages, and
              attachments. This cannot be undone.
            </p>
            <div className="ai-confirm-actions">
              <button
                disabled={busy}
                onClick={() => {
                  const target = surface.conversation;
                  void act(async () => {
                    await request(`/ai/conversations/${target.id}`, {
                      method: "DELETE",
                    });
                    setRecentThreads((items) =>
                      items.filter((item) => item.id !== target.id),
                    );
                    setLibraryThreads((items) =>
                      items.filter((item) => item.id !== target.id),
                    );
                    if (selected === target.id) {
                      setSelected("");
                      setSelectedThread(null);
                      setData(empty);
                    }
                    setSurface({ kind: "none" });
                    setNotice(`“${target.title}” was deleted.`);
                  });
                }}
              >
                Delete conversation
              </button>
              <button
                className="secondary"
                onClick={() => setSurface({ kind: surface.returnTo })}
              >
                Keep conversation
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="ai-scroll">
        <div
          className="ai-messages"
          role="log"
          aria-label="Conversation messages"
          aria-live="polite"
        >
          {data.hasOlder && (
            <button
              className="secondary ai-load-older"
              disabled={busy}
              onClick={() => void loadOlderMessages()}
            >
              Load older messages
            </button>
          )}
          {loading ? (
            <p>Loading your assistant…</p>
          ) : (
            data.messages.length === 0 && (
              <div className="ai-empty">
                <h2>Think it through together.</h2>
                <p>What would you like to work through?</p>
                <div className="ai-starters">
                  {(focus === "finance"
                    ? [
                        "Summarize my saved finances",
                        "Compare retirement scenarios",
                      ]
                    : [
                        "Summarize our household",
                        "Help me plan our financial goals",
                      ]
                  ).map((prompt) => (
                    <button
                      key={prompt}
                      className="secondary"
                      onClick={() => {
                        setMessage(prompt);
                        compose.current?.focus();
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )
          )}
          {data.messages.map((m) => (
            <article className={`ai-message ${m.role}`} key={m.id}>
              <strong>{m.role === "user" ? "You" : "Luna"}</strong>
              <div>{m.content}</div>
            </article>
          ))}
          {active && (
            <p className="ai-progress" role="status">
              Working with your household context…{" "}
              <button
                className="secondary"
                disabled={data.run?.cancel_requested}
                onClick={() =>
                  void act(async () => {
                    await request(`/ai/runs/${data.run!.id}/cancel`, post({}));
                    setNotice(
                      "Stop requested. A response already in progress may still incur usage.",
                    );
                  })
                }
              >
                Stop
              </button>
            </p>
          )}
          {uncertain && (
            <p className="notice">
              This response was interrupted. Its reserved credits are
              temporarily held while automatic recovery runs, normally within 30
              minutes. This conversation will update when you can continue.
            </p>
          )}
          {data.run?.error && !uncertain && (
            <p className="notice">
              {ERROR_TEXT[data.run.error] ??
                "The response stopped. Completed work is saved."}
            </p>
          )}
        </div>
        {data.proposals.map((p) => (
          <AIActionReview
            key={p.id}
            proposal={p}
            busy={busy}
            request={request}
            onRun={(operation) => void act(operation)}
            autoOpen={autoReviewId === p.id}
            automaticActionsEnabled={ent?.automaticActionsEnabled === true}
          />
        ))}
        {data.attachments.length > 0 && (
          <details className="ai-attachment-details">
            <summary>Attachments · {data.attachments.length}</summary>
            <div className="ai-attachments">
              <p>Up to five latest files are included in each response.</p>
              {data.attachments.map((file) => (
                <span key={file.id}>
                  {file.name}
                  <button
                    aria-label={`Remove ${file.name}`}
                    disabled={busy || !!active}
                    onClick={() =>
                      void act(async () => {
                        await request(`/ai/attachments/${file.id}`, {
                          method: "DELETE",
                        });
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </details>
        )}
        {ent && !ent.enabled && (
          <p className="notice">
            AI is being set up. Chat will become available when configuration is
            complete.
          </p>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="ai-visually-hidden" htmlFor="ai-message">
          Message Luna
        </label>
        <textarea
          id="ai-message"
          ref={compose}
          value={message}
          maxLength={8000}
          disabled={busy || !!active || uncertain || voiceRecording}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Ask a question or describe a scenario…"
          rows={1}
        />
        {files.length > 0 && (
          <p>
            {files.map((f) => f.name).join(", ")}{" "}
            <button
              type="button"
              className="secondary"
              onClick={() => setFiles([])}
            >
              Clear files
            </button>
          </p>
        )}
        <div className="ai-compose-actions">
          <VoiceInputControl
            sessionKey={`${household}:${selected || "new"}`}
            hasDraft={hasVoiceDraft}
            onRecordingStart={beginVoiceInput}
            onTranscript={receiveVoiceTranscript}
            onDiscard={() => {
              setMessage(voiceBase.current);
              setHasVoiceDraft(false);
            }}
            onRecordingChange={setVoiceRecording}
          />

          <label className="ai-file-button">
            <Paperclip size={18} />
            <span>Attach</span>
            <input
              type="file"
              aria-label="Attach files"
              accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
              multiple
              disabled={busy || !!active}
              onChange={(e) => {
                const next = Array.from(e.target.files ?? []);
                if (next.length > 5 || next.some((f) => f.size > 10485760))
                  setError(
                    "Choose up to five files, no larger than 10 MB each.",
                  );
                else setFiles(next);
                e.target.value = "";
              }}
            />
          </label>
          {(ent?.models.length ?? 0) > 1 && (
            <select
              aria-label="AI model"
              value={model}
              disabled={busy || !!active}
              onChange={(e) => setModel(e.target.value)}
            >
              {(ent?.models ?? [{ id: "gpt-5.6-luna", name: "Luna" }]).map(
                (m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ),
              )}
            </select>
          )}
          <button
            type="submit"
            disabled={
              !message.trim() ||
              busy ||
              !!active ||
              uncertain ||
              !ent?.enabled ||
              voiceRecording
            }
          >
            <Send size={16} /> Send
          </button>
        </div>
        <details className="ai-file-help">
          <summary>File types & limits</summary>
          <small>
            PDF (50 pages), JPG, PNG, TXT or CSV. Up to five files, 10 MB each.
            Text/CSV: 100 KB.
          </small>
        </details>
      </form>
    </section>
  );
}
