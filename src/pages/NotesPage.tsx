import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Plus, Search, X } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import {
  clearNoteDrafts,
  draftKey,
  errorMessage,
  newMutation,
  notesService,
  readDraft,
  writeDraft,
  type Note,
  type NoteBlock,
  type NoteMutation,
  type NoteRevision,
  type NotesService,
} from "../lib/notes";
import { useNoteNavigation } from "../lib/noteNavigation";
import { NoteRow } from "../components/NoteRow";
import "./home-notes.css";

const NoteEditor = lazy(() =>
  import("../components/NoteEditor").then((module) => ({
    default: module.NoteEditor,
  })),
);
const NewNote = lazy(() =>
  import("../components/NewNote").then((module) => ({
    default: module.NewNote,
  })),
);
const NoteHistoryDialog = lazy(() =>
  import("../components/NoteHistoryDialog").then((module) => ({
    default: module.NoteHistoryDialog,
  })),
);

function DetailFallback({ label = "Opening note…" }: { label?: string }) {
  return (
    <p className="notes-list-message" role="status">
      {label}
    </p>
  );
}

export function NotesPage() {
  const { current, members, households, setCurrentId } = useHouseholds();
  const { user } = useAuth();
  if (!current || !user)
    return (
      <main>
        <h1>Notes</h1>
        <p>Select a household to open shared notes.</p>
      </main>
    );
  return (
    <NotesWorkspace
      key={`${user.id}:${current.id}`}
      household={current.id}
      householdName={current.name}
      user={user.id}
      memberName={(id) =>
        members.find((member) => member.user_id === id)?.profile
          ?.display_name || "Household member"
      }
      otherHousehold={(id) =>
        households.find((household) => household.id === id)?.name
      }
      switchHousehold={setCurrentId}
    />
  );
}
type Props = {
  household: string;
  householdName: string;
  user: string;
  memberName: (id: string) => string;
  service?: NotesService;
  basePath?: string;
  otherHousehold?: (id: string) => string | undefined;
  switchHousehold?: (id: string) => void;
  savedMessage?: string;
};
type Pending = {
  recoveryKey?: string;
  note: Note;
  mutation: NoteMutation;
  error?: string;
  conflict?: boolean;
};
export function NotesWorkspace({
  household,
  householdName,
  user,
  memberName,
  service = notesService,
  basePath = "/notes",
  otherHousehold,
  switchHousehold,
  savedMessage,
}: Props) {
  const { noteId } = useParams();
  const navigate = useNavigate();
  const guard = useNoteNavigation();
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState<Note | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [listEpoch, setListEpoch] = useState(0);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [openError, setOpenError] = useState("");
  const [accessLost, setAccessLost] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const jobs = useRef<Pending[]>([]);
  const running = useRef<Promise<boolean> | null>(null);
  const alive = useRef(true);
  const generation = useRef(0);
  const selectionGeneration = useRef(0);
  const query = useRef({ search, archived });
  query.current = { search, archived };
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const [history, setHistory] = useState<NoteRevision[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [undo, setUndo] = useState<Note | null>(null);
  const listElement = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const listWindowScroll = useRef(0);
  const lastOpened = useRef(noteId);
  const titleHeading = useRef<HTMLHeadingElement>(null);
  const [focusBlock, setFocusBlock] = useState<string | null>(null);
  const merge = useCallback(
    (note: Note) => {
      if (!alive.current || note.household_id !== household) return;
      setNotes((previous) =>
        previous.map((item) =>
          item.id === note.id && item.revision <= note.revision ? note : item,
        ),
      );
      setSelected((previous) => {
        if (previous?.id !== note.id || previous.revision > note.revision)
          return previous;
        // Keep a dirty deleted block mounted until its editor resolves the conflict.
        const retained = previous.blocks.filter(
          (block) =>
            !note.blocks.some((b) => b.id === block.id) &&
            readDraft(draftKey(user, household, note.id, block.id)),
        );
        return retained.length
          ? { ...note, blocks: [...note.blocks, ...retained] }
          : note;
      });
    },
    [household, user],
  );
  const load = useCallback(
    async (reorder = false) => {
      const request = ++generation.current;
      try {
        const result = await service.list(
          household,
          query.current.search,
          query.current.archived,
        );
        if (!alive.current || request !== generation.current) return;
        setNotes((previous) => {
          if (reorder) return result;
          const byId = new Map(result.map((note) => [note.id, note]));
          return [
            ...previous
              .filter((note) => byId.has(note.id))
              .map((note) => byId.get(note.id)!),
            ...result.filter(
              (note) => !previous.some((old) => old.id === note.id),
            ),
          ];
        });
        setError("");
        setLoading(false);
        setAccessLost(false);
        setVerified(true);
      } catch (reason) {
        if (alive.current && request === generation.current) {
          setError(errorMessage(reason));
          setLoading(false);
          if (errorMessage(reason) === "Household access ended") {
            setAccessLost(true);
            setNotes([]);
            setSelected(null);
            clearNoteDrafts(user, household);
            jobs.current = [];
            setPending([]);
          }
        }
      }
    },
    [household, service, user],
  );
  const open = useCallback(async () => {
    const id = noteIdRef.current;
    if (!id || id === "new") return;
    const request = ++selectionGeneration.current;
    try {
      const result = await service.get(id);
      if (
        !alive.current ||
        request !== selectionGeneration.current ||
        noteIdRef.current !== id
      )
        return;
      if (!result) {
        setSelected(null);
        setOpenError(
          "This note is unavailable. It may have been removed, or you may no longer have access.",
        );
        clearNoteDrafts(user, household, id);
      } else {
        setOpenError("");
        if (selectedRef.current?.id === result.id) merge(result);
        else setSelected(result);
      }
    } catch (reason) {
      if (alive.current && request === selectionGeneration.current)
        setOpenError(errorMessage(reason));
    } finally {
      if (alive.current && request === selectionGeneration.current)
        setOpening(false);
    }
  }, [household, merge, service, user]);
  useEffect(() => {
    alive.current = true;
    const refresh = () => {
      void load();
      void open();
    };
    const unsubscribe = service.subscribe(household, refresh);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("nomarion-notes-updated", refresh);
    return () => {
      alive.current = false;
      generation.current++;
      selectionGeneration.current++;
      unsubscribe();
      clearInterval(poll);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("nomarion-notes-updated", refresh);
    };
  }, [household, load, open, service]);
  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(
      () => {
        void load(true);
      },
      search ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [search, archived, load]);
  useEffect(() => {
    // A successful create already returned an authorized snapshot. Keep its editor
    // mounted while the URL changes and the background read confirms it.
    const alreadyOpen =
      selectedRef.current?.id === noteId &&
      selectedRef.current?.household_id === household;
    if (!alreadyOpen) setSelected(null);
    setOpenError("");
    setHistory(null);
    selectionGeneration.current++;
    if (noteId && noteId !== "new") {
      setOpening(!alreadyOpen);
      void open();
    } else {
      setOpening(false);
      void load(true);
      if (listElement.current)
        listElement.current.scrollTop = listScroll.current;
    }
  }, [noteId, open, load, household]);
  useEffect(() => {
    if (selected && !opening && !focusBlock)
      titleHeading.current?.focus({ preventScroll: true });
  }, [selected?.id, opening]);
  useEffect(() => {
    if (!focusBlock) return;
    const timer = setTimeout(() => {
      const element = document
        .getElementById(`note-block-${focusBlock}`)
        ?.querySelector<HTMLElement>('[contenteditable="true"]');
      if (element) {
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        setFocusBlock(null);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [selected?.blocks.length, focusBlock]);
  useEffect(() => {
    if (noteId) {
      lastOpened.current = noteId;
      if (window.innerWidth <= 780) window.scrollTo({ top: 0 });
      return;
    }
    setListEpoch((value) => value + 1);
    const timer = setTimeout(() => {
      const link = Array.from(
        listElement.current?.querySelectorAll<HTMLAnchorElement>(
          "a.note-row-link",
        ) ?? [],
      ).find(
        (item) =>
          item.getAttribute("href") === `${basePath}/${lastOpened.current}`,
      );
      link?.focus({ preventScroll: true });
      if (window.innerWidth <= 780)
        window.scrollTo({ top: listWindowScroll.current });
    }, 0);
    return () => {
      clearTimeout(timer);
      listWindowScroll.current = window.scrollY;
    };
  }, [noteId, basePath]);
  const syncJobs = useCallback(() => {
    if (alive.current) setPending([...jobs.current]);
  }, []);
  const flushJobs = useCallback(async (): Promise<boolean> => {
    if (running.current) return running.current;
    const save = async () => {
      for (const job of [...jobs.current]) {
        if (job.conflict) return false;
        try {
          const result = await service.mutate(job.note.id, job.mutation);
          if (!alive.current) return false;
          merge(result.note);
          if (result.conflict) {
            job.note = result.note;
            job.conflict = true;
            job.error =
              "This item changed. Review the latest version before trying again.";
            syncJobs();
            return false;
          }
          if (job.recoveryKey) writeDraft(job.recoveryKey, null);
          jobs.current = jobs.current.filter((item) => item !== job);
          syncJobs();
          if (job.mutation.operation === "archive") {
            setUndo(result.note);
            void load(true);
          }
          if (job.mutation.operation === "add")
            setFocusBlock(job.mutation.target);
        } catch (reason) {
          job.error = errorMessage(reason);
          syncJobs();
          return false;
        }
      }
      return jobs.current.length === 0;
    };
    running.current = save();
    try {
      return await running.current;
    } finally {
      running.current = null;
    }
  }, [load, merge, service, syncJobs]);
  useEffect(
    () =>
      guard.register({
        dirty: () => jobs.current.length > 0,
        flush: flushJobs,
        discard: () => {
          jobs.current = [];
          syncJobs();
        },
      }),
    [guard.register, flushJobs, syncJobs],
  );
  const act = (note: Note, mutation: NoteMutation, recoveryKey?: string) => {
    if (jobs.current.length) return;
    jobs.current.push({ note, mutation, recoveryKey });
    syncJobs();
    void flushJobs();
  };
  const busy = pending.length > 0;
  const add = (kind: NoteBlock["kind"], after?: string) => {
    if (selected)
      act(
        selected,
        newMutation(
          "add",
          selected.revision,
          { text: "", kind, ...(after ? { after } : {}) },
          crypto.randomUUID(),
        ),
      );
  };
  async function showHistory() {
    if (!selected) return;
    const id = selected.id;
    setHistoryLoading(true);
    setHistoryError("");
    setHistory([]);
    try {
      const result = await service.history(id);
      if (alive.current && noteIdRef.current === id) setHistory(result);
    } catch (reason) {
      setHistoryError(errorMessage(reason));
    } finally {
      setHistoryLoading(false);
    }
  }

  if (accessLost)
    return (
      <main className="notes-page">
        <h1>Notes</h1>
        <p role="alert">You no longer have access to this household’s notes.</p>
      </main>
    );
  const selectedHere = selected?.household_id === household ? selected : null;
  return (
    <main className={`notes-page ${noteId ? "notes-detail-open" : ""}`}>
      <header className="notes-page-header">
        <div>
          <h1>Notes</h1>
          <p>Shared with your household.</p>
        </div>
        <Link className="notes-new-button" to={`${basePath}/new`}>
          <Plus size={18} /> New note
        </Link>
      </header>
      <div className="notes-collaboration-status" aria-label="Sharing scope">
        <span>Everyone in {householdName} can view and edit.</span>
        {!!pending.length && (
          <span role="status" aria-live="polite">
            {pending.some((job) => job.error)
              ? "Needs attention"
              : "Saving changes…"}
          </span>
        )}
      </div>
      {pending
        .filter((job) => job.error)
        .map((job) => (
          <div
            className="note-action-status"
            key={job.mutation.id}
            role={job.error ? "alert" : "status"}
          >
            {job.error ?? "Saving…"}
            {job.error && (
              <>
                <button
                  className="secondary"
                  onClick={() => {
                    if (job.conflict) {
                      const block = job.note.blocks.find(
                        (b) => b.id === job.mutation.target,
                      );
                      if (
                        job.mutation.target &&
                        !block &&
                        job.mutation.operation !== "add"
                      ) {
                        jobs.current = [];
                        syncJobs();
                        return;
                      }
                      job.mutation = newMutation(
                        job.mutation.operation,
                        job.mutation.operation === "check"
                          ? block!.check_version
                          : job.mutation.operation === "remove"
                            ? block!.version
                            : job.note.revision,
                        job.mutation.operation === "remove"
                          ? block!.check_version
                          : job.mutation.value,
                        job.mutation.target,
                      );
                      job.conflict = false;
                    }
                    void flushJobs();
                  }}
                >
                  {job.conflict ? "Apply again to latest" : "Retry saving"}
                </button>
                <button
                  className="secondary"
                  onClick={() => {
                    jobs.current = [];
                    syncJobs();
                    void load();
                    void open();
                  }}
                >
                  Use shared version
                </button>
              </>
            )}
          </div>
        ))}
      <div className="notes-workspace">
        <section className="notes-list-panel" aria-label="Household notes">
          <div className="notes-list-controls">
            <label className="notes-search">
              <Search size={18} />
              <input
                aria-label="Search notes"
                type="search"
                placeholder="Search notes…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="notes-list-tools">
              <label>
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(event) => setArchived(event.target.checked)}
                />{" "}
                Archived
              </label>
              <button
                className="notes-text-button"
                onClick={() => {
                  void load(true);
                }}
              >
                Refresh
              </button>
            </div>
          </div>
          {error && (
            <p className="notice" role="alert">
              Couldn’t load notes. {error}{" "}
              <button
                className="secondary"
                onClick={() => {
                  void load(true);
                }}
              >
                Try again
              </button>
            </p>
          )}
          <div
            className="notes-list"
            ref={listElement}
            onScroll={(event) => {
              listScroll.current = event.currentTarget.scrollTop;
            }}
          >
            {loading && !notes.length ? (
              <p className="notes-list-message" role="status">
                Loading notes…
              </p>
            ) : !notes.length && !error ? (
              <div className="notes-list-message">
                <FileText size={28} />
                <h2>
                  {search
                    ? "No matching notes"
                    : archived
                      ? "No archived notes"
                      : "No notes yet"}
                </h2>
                <p>
                  {search
                    ? "Try another word or clear your search."
                    : archived
                      ? "Notes you archive will be kept here."
                      : "Add a note or checklist."}
                </p>
                {search ? (
                  <button className="secondary" onClick={() => setSearch("")}>
                    Clear search
                  </button>
                ) : (
                  !archived && <Link to={`${basePath}/new`}>Create a note</Link>
                )}
              </div>
            ) : (
              notes.map((note) => (
                <NoteRow
                  key={`${note.id}:${archived}:${search}:${listEpoch}`}
                  note={note}
                  active={note.id === noteId}
                  basePath={basePath}
                  memberName={memberName}
                  busy={busy}
                  onCheck={(block, checked) =>
                    act(
                      note,
                      newMutation(
                        "check",
                        block.check_version,
                        checked,
                        block.id,
                      ),
                    )
                  }
                />
              ))
            )}
            {notes.length === 100 && (
              <p className="notes-list-message">
                Showing 100 notes. Search to find more.
              </p>
            )}
          </div>
        </section>
        <section className="notes-editor-panel" aria-label="Shared note">
          {noteId && (
            <Link className="notes-back" to={basePath}>
              <ArrowLeft size={16} /> All notes
            </Link>
          )}
          {undo && (
            <div className="note-undo" role="status">
              {undo.archived_at ? "Note archived." : "Note restored."}
              <button
                className="notes-text-button"
                disabled={busy}
                onClick={() => {
                  act(
                    undo,
                    newMutation("archive", undo.revision, !undo.archived_at),
                  );
                  setUndo(null);
                }}
              >
                Undo
              </button>
              <button
                className="notes-icon-button"
                aria-label="Dismiss"
                onClick={() => setUndo(null)}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {openError && selected && (
            <p className="notice" role="alert">
              Couldn’t refresh this note. Your editor is still open.{" "}
              <button
                className="secondary"
                onClick={() => {
                  void open();
                }}
              >
                Retry refresh
              </button>
            </p>
          )}
          {opening ? (
            <p role="status">Opening note…</p>
          ) : openError && !selected ? (
            <div className="notice" role="alert">
              {openError}
              <button
                className="secondary"
                onClick={() => {
                  void open();
                }}
              >
                Try again
              </button>
            </div>
          ) : noteId === "new" && !verified && loading ? (
            <p role="status">Preparing a shared note…</p>
          ) : noteId === "new" && !verified && error ? (
            <p role="alert">
              Connect to your household before opening a recovery draft.
            </p>
          ) : noteId === "new" ? (
            <Suspense fallback={<DetailFallback label="Preparing editor…" />}>
              <NewNote
                key={`${household}:new`}
                household={household}
                user={user}
                service={service}
                onCreated={(note, focusedBlock) => {
                  setNotes((previous) => [
                    ...previous.filter(
                      (item) => item.pinned_at && item.id !== note.id,
                    ),
                    note,
                    ...previous.filter(
                      (item) => !item.pinned_at && item.id !== note.id,
                    ),
                  ]);
                  setSelected(note);
                  if (!guard.isLeaving()) {
                    setFocusBlock(focusedBlock ?? note.blocks[0]?.id ?? null);
                    navigate(`${basePath}/${note.id}`, { replace: true });
                  }
                }}
              />
            </Suspense>
          ) : selected && !selectedHere ? (
            <div className="notes-list-message">
              <h2>Open in its household</h2>
              <p>
                This shared note belongs to{" "}
                {otherHousehold?.(selected.household_id) ??
                  "another household you belong to"}
                .
              </p>
              <button
                onClick={() => {
                  void guard.run(() =>
                    switchHousehold?.(selected.household_id),
                  );
                }}
              >
                Switch household
              </button>
            </div>
          ) : selectedHere && !accessLost ? (
            <Suspense fallback={<DetailFallback />}>
              <NoteEditor
                selectedHere={selectedHere}
                selectedRef={selectedRef}
                household={household}
                householdName={householdName}
                user={user}
                busy={busy}
                service={service}
                memberName={memberName}
                act={act}
                merge={merge}
                add={add}
                showHistory={showHistory}
                titleHeading={titleHeading}
                savedMessage={savedMessage}
              />
            </Suspense>
          ) : (
            !noteId && (
              <div className="notes-editor-empty">
                <FileText size={32} />
                <h2>Select a note</h2>
                <Link to={`${basePath}/new`}>Create a note</Link>
              </div>
            )
          )}
        </section>
      </div>
      {history !== null && (
        <Suspense fallback={null}>
          <NoteHistoryDialog
            history={history}
            historyLoading={historyLoading}
            historyError={historyError}
            memberName={memberName}
            disabled={busy || !!selectedHere?.archived_at}
            onClose={() => setHistory(null)}
            onRestore={(revision) => {
              setHistory(null);
              void guard.run(() => {
                const current = selectedRef.current;
                if (current)
                  act(
                    current,
                    newMutation("restore", current.revision, revision),
                  );
              });
            }}
          />
        </Suspense>
      )}
    </main>
  );
}
