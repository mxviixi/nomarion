import { NoteFormattingProvider, NoteRichText } from "./NoteRichText";
import {
  encodeContent,
  type NoteContent,
  type NoteInline,
} from "../lib/noteFormatting";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  draftKey,
  errorMessage,
  newMutation,
  type Note,
  type NoteMutation,
  type NotesService,
} from "../lib/notes";
import { useNoteNavigation } from "../lib/noteNavigation";

type Draft = {
  id: string;
  blockId: string;
  text: string;
  kind?: NoteContent["kind"];
  inline?: NoteInline[];
  continuation?: NoteMutation;
  sent?: string;
  mutation?: NoteMutation;
  saved?: Note;
  expires: number;
};
export function NewNote({
  household,
  user,
  service,
  onCreated,
}: {
  household: string;
  user: string;
  service: NotesService;
  onCreated: (note: Note, focusedBlock?: string) => void;
}) {
  const key = draftKey(user, household, "new", "body");
  const [recovery] = useState<Draft | null>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? "null");
      return value &&
        value.expires > Date.now() &&
        typeof value.text === "string"
        ? value
        : null;
    } catch {
      return null;
    }
  });
  const state = useRef<Draft>(
    recovery ?? {
      id: crypto.randomUUID(),
      blockId: crypto.randomUUID(),
      text: "",
      expires: Date.now() + 7 * 86400000,
    },
  );
  const [content, setContent] = useState<NoteContent>({
    text: recovery?.text ?? "",
    kind: recovery?.kind ?? "text",
    inline: recovery?.inline,
  });
  const [status, setStatus] = useState(
    recovery
      ? "Recovered unsaved note. Review it, then save."
      : "Shared automatically when saved",
  );
  const [error, setError] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const dirty = useRef(!!recovery);
  const flight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const maxTimer = useRef<ReturnType<typeof setTimeout>>();
  const latestCreated = useRef(onCreated);
  latestCreated.current = onCreated;
  const mounted = useRef(true);
  const guard = useNoteNavigation();
  const persist = useCallback(() => {
    if (!mounted.current) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ ...state.current, saved: undefined }),
      );
    } catch {
      if (mounted.current) setStorageWarning(true);
    }
  }, [key]);
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    clearTimeout(maxTimer.current);
    maxTimer.current = undefined;
    if (flight.current) return flight.current;
    if (!dirty.current) return true;
    if (!state.current.text.trim() && !state.current.sent) {
      dirty.current = false;
      return true;
    }
    const save = async () => {
      try {
        if (mounted.current) {
          setStatus("Saving…");
          setError("");
        }
        const s = state.current;
        if (!s.saved) {
          s.sent ??= s.text;
          persist();
          s.saved = await service.create(household, s.id, s.blockId, s.sent);
          if (
            s.saved.blocks[0]?.id !== s.blockId ||
            (s.saved.blocks[0].version > 1 &&
              !s.mutation &&
              encodeContent(s.saved.blocks[0]) !==
                encodeContent({
                  text: s.text,
                  kind: s.kind ?? "text",
                  inline: s.inline,
                }))
          ) {
            s.saved = undefined;
            throw new Error(
              "This recovered note changed. Your writing is kept here; copy it before opening the shared note.",
            );
          }
          persist();
        }
        while (
          encodeContent(s.saved.blocks[0]) !==
          encodeContent({
            text: s.text,
            kind: s.kind ?? "text",
            inline: s.inline,
          })
        ) {
          s.mutation ??= newMutation(
            "edit",
            s.saved.blocks[0].version,
            { text: s.text, kind: s.kind ?? "text", inline: s.inline },
            s.blockId,
          );
          persist();
          const result = await service.mutate(s.id, s.mutation);
          if (result.conflict)
            throw new Error(
              "This recovered note changed. Your text is kept here; copy it before opening the shared note.",
            );
          const sent = s.mutation.value;
          if (
            typeof sent !== "object" ||
            encodeContent(result.note.blocks[0]) !== encodeContent(sent)
          )
            throw new Error(
              "This note changed after saving. Your draft is kept here; copy it before opening the shared note.",
            );
          s.saved = result.note;
          s.mutation = undefined;
          persist();
        }
        if (s.continuation) {
          const result = await service.mutate(s.id, s.continuation);
          if (result.conflict)
            throw new Error(
              "The note changed. Your draft is kept here; retry saving.",
            );
          s.saved = result.note;
        }
        dirty.current = false;
        try {
          localStorage.removeItem(key);
        } catch {
          /* Save succeeded. */
        }
        if (mounted.current) {
          setStatus("Saved");
          latestCreated.current(s.saved, s.continuation?.target ?? s.blockId);
        }
        return true;
      } catch (reason) {
        if (mounted.current) {
          setStatus("Couldn’t save");
          setError(errorMessage(reason));
        }
        return false;
      }
    };
    flight.current = save();
    try {
      return await flight.current;
    } finally {
      flight.current = null;
    }
  }, [household, key, persist, service]);
  const discard = useCallback(() => {
    dirty.current = false;
    clearTimeout(timer.current);
    clearTimeout(maxTimer.current);
    try {
      localStorage.removeItem(key);
    } catch {
      /* No storage. */
    }
    if (mounted.current) setContent({ text: "", kind: "text" });
  }, [key]);
  useEffect(
    () => guard.register({ dirty: () => dirty.current, flush, discard }),
    [guard.register, flush, discard],
  );
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const online = () => {
      void flush();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("online", online);
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      clearTimeout(maxTimer.current);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("online", online);
    };
  }, [flush]);
  return (
    <section className="note-new-editor" aria-label="New shared note">
      <h2>New note</h2>
      <p className="note-muted">
        Everyone in this household can view and edit.
      </p>
      <NoteFormattingProvider>
        <NoteRichText
          autoFocus
          label="New note content"
          value={content}
          number={1}
          onChange={(value) => {
            state.current.expires = Date.now() + 7 * 86400000;
            Object.assign(state.current, value, { inline: value.inline });
            setContent(value);
            dirty.current = !!value.text.trim() || !!state.current.sent;
            persist();
            setStatus("Unsaved changes");
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
              void flush();
            }, 650);
            maxTimer.current ??= setTimeout(() => {
              void flush();
            }, 3000);
          }}
          onContinue={() => {
            if (!state.current.text.trim()) {
              state.current.kind = "text";
              setContent((value) => ({ ...value, kind: "text" }));
              persist();
              return;
            }
            state.current.continuation ??= newMutation(
              "add",
              1,
              {
                text: "",
                kind: content.kind.startsWith("heading")
                  ? "text"
                  : content.kind,
                after: state.current.blockId,
              },
              crypto.randomUUID(),
            );
            persist();
            void flush();
          }}
        />
      </NoteFormattingProvider>
      <div className="notes-actions">
        <span>{status}</span>
        <button
          className="secondary"
          onClick={() => {
            void flush();
          }}
        >
          Save now
        </button>
      </div>
      {storageWarning && (
        <p role="alert">
          Draft recovery is unavailable in this browser. Keep this page open
          until saved.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
