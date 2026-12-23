import {
  encodeContent,
  decodeContent,
  type NoteContent,
} from "./noteFormatting";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  errorMessage,
  newMutation,
  readDraft,
  writeDraft,
  type Note,
  type NoteBlock,
  type NoteMutation,
  type NotesService,
} from "./notes";
import { useNoteNavigation } from "./noteNavigation";

type FieldOptions = {
  note: Note;
  block?: NoteBlock;
  draftKey: string;
  service: NotesService;
  onSaved: (note: Note) => void;
};
export function useNoteField({
  note,
  block,
  draftKey,
  service,
  onSaved,
}: FieldOptions) {
  const serverText = block ? encodeContent(block) : note.title;
  const serverVersion = block ? block.version : note.title_version;
  const [text, setText] = useState(serverText);
  const [status, setStatus] = useState("Saved");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<Note | null>(null);
  const [recovery, setRecovery] = useState(() => readDraft(draftKey));
  const [storageWarning, setStorageWarning] = useState(false);
  const state = useRef({
    text: serverText,
    base: serverText,
    version: serverVersion,
    dirty: false,
    mutation: undefined as NoteMutation | undefined,
    stopped: false,
  });
  const latest = useRef({ note, block, onSaved, serverText, serverVersion });
  latest.current = { note, block, onSaved, serverText, serverVersion };
  const flight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const maxTimer = useRef<ReturnType<typeof setTimeout>>();
  const mounted = useRef(true);
  const guard = useNoteNavigation();
  const stopTimers = useCallback(() => {
    clearTimeout(timer.current);
    clearTimeout(maxTimer.current);
    maxTimer.current = undefined;
  }, []);
  const persist = useCallback(() => {
    if (!mounted.current) return;
    const s = state.current;
    const ok = writeDraft(
      draftKey,
      s.dirty
        ? {
            text: latest.current.block ? decodeContent(s.text).text : s.text,
            inline: latest.current.block
              ? decodeContent(s.text).inline
              : undefined,
            expected: s.version,
            kind: latest.current.block ? decodeContent(s.text).kind : undefined,
            mutation: s.mutation,
          }
        : null,
    );
    if (mounted.current) setStorageWarning(!ok);
  }, [draftKey]);
  const flush = useCallback(async (): Promise<boolean> => {
    stopTimers();
    if (flight.current) {
      const ok = await flight.current;
      return ok && state.current.dirty ? flush() : ok;
    }
    const s = state.current;
    if (!s.dirty) return true;
    if (s.stopped) return false;
    const save = async () => {
      while (s.dirty && !s.stopped) {
        const current = latest.current;
        const sent =
          s.mutation ??
          newMutation(
            current.block ? "edit" : "title",
            s.version,
            current.block ? decodeContent(s.text) : s.text,
            current.block?.id,
          );
        s.mutation = sent;
        persist();
        if (mounted.current) {
          setStatus("Saving…");
          setError("");
        }
        try {
          const result = await service.mutate(current.note.id, sent);
          if (result.conflict) {
            s.stopped = true;
            if (mounted.current) {
              setConflict(result.note);
              setStatus("Needs review");
            }
            return false;
          }
          const savedBlock = current.block
            ? result.note.blocks.find((b) => b.id === current.block!.id)
            : undefined;
          // A replay can return a newer snapshot. Only advance the base to the value actually submitted.
          const sentText =
            typeof sent.value === "string"
              ? sent.value
              : typeof sent.value === "object"
                ? encodeContent(sent.value)
                : "";
          const returnedText = current.block
            ? savedBlock
              ? encodeContent(savedBlock)
              : undefined
            : result.note.title;
          if (returnedText !== sentText) {
            s.stopped = true;
            s.mutation = undefined;
            persist();
            if (mounted.current) {
              setConflict(result.note);
              setStatus("Needs review");
            }
            return false;
          }
          s.base = sentText;
          s.version = current.block
            ? savedBlock!.version
            : result.note.title_version;
          s.mutation = undefined;
          s.dirty = s.text !== s.base;
          persist();
          if (mounted.current) current.onSaved(result.note);
        } catch (reason) {
          if (mounted.current) {
            setError(errorMessage(reason));
            setStatus("Couldn’t save");
          }
          return false;
        }
      }
      if (mounted.current) setStatus("Saved");
      return !s.dirty;
    };
    flight.current = save();
    try {
      return await flight.current;
    } finally {
      flight.current = null;
    }
  }, [persist, service, stopTimers]);
  const discard = useCallback(() => {
    stopTimers();
    const current = latest.current;
    state.current = {
      text: current.serverText,
      base: current.serverText,
      version: current.serverVersion,
      dirty: false,
      mutation: undefined,
      stopped: false,
    };
    writeDraft(draftKey, null);
    if (mounted.current) {
      setText(current.serverText);
      setConflict(null);
      setRecovery(null);
      setError("");
      setStatus("Saved");
    }
  }, [draftKey, stopTimers]);
  useEffect(
    () => guard.register({ dirty: () => state.current.dirty, flush, discard }),
    [guard.register, flush, discard],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopTimers();
    };
  }, [stopTimers]);
  useEffect(() => {
    if (!state.current.dirty) {
      state.current.text = serverText;
      state.current.base = serverText;
      state.current.version = serverVersion;
      setText(serverText);
    }
  }, [serverText, serverVersion]);
  useEffect(() => {
    const online = () => {
      if (state.current.dirty) void flush();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") online();
    };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush]);
  function change(value: string) {
    state.current.text = value;
    state.current.dirty =
      value !== state.current.base || !!state.current.mutation;
    setText(value);
    setRecovery(null);
    persist();
    setStatus(state.current.dirty ? "Unsaved changes" : "Saved");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush();
    }, 650);
    maxTimer.current ??= setTimeout(() => {
      void flush();
    }, 3000);
  }
  function recover() {
    if (!recovery) return;
    const recovered = block
      ? encodeContent({
          text: recovery.text,
          kind: recovery.kind ?? block.kind,
          inline: recovery.inline,
        })
      : recovery.text;
    state.current.text = recovered;
    state.current.version = recovery.expected;
    state.current.dirty = true;
    state.current.mutation = recovery.mutation;
    setText(recovered);
    setRecovery(null);
    persist();
    void flush();
  }
  function resolve(value: string) {
    if (!conflict || conflict.archived_at) return;
    const remote = block
      ? conflict.blocks.find((b) => b.id === block.id)
      : undefined;
    if (block && !remote) return;
    state.current.version = block ? remote!.version : conflict.title_version;
    state.current.base = block ? encodeContent(remote!) : conflict.title;
    state.current.text = value;
    state.current.dirty = true;
    state.current.mutation = undefined;
    state.current.stopped = false;
    setText(value);
    setConflict(null);
    persist();
    void flush();
  }
  async function endList() {
    if (!(await flush()) || !latest.current.block) return;
    const s = state.current;
    s.mutation = newMutation(
      "edit",
      s.version,
      { ...decodeContent(s.text), kind: "text" },
      latest.current.block.id,
    );
    s.text = encodeContent({ ...decodeContent(s.text), kind: "text" });
    setText(s.text);
    s.dirty = true;
    persist();
    await flush();
  }
  function useLatest() {
    if (!conflict) return;
    const remote = block
      ? conflict.blocks.find((b) => b.id === block.id)
      : undefined;
    const value = block
      ? encodeContent(remote ?? { text: "", kind: "text" })
      : conflict.title;
    state.current = {
      text: value,
      base: value,
      version: block ? (remote?.version ?? 0) : conflict.title_version,
      dirty: false,
      mutation: undefined,
      stopped: false,
    };
    writeDraft(draftKey, null);
    setText(value);
    setConflict(null);
    setError("");
    setStatus("Saved");
    onSaved(conflict);
  }
  return {
    text: block ? decodeContent(text).text : text,
    content: block ? decodeContent(text) : undefined,
    change: (value: string) =>
      change(
        block
          ? encodeContent({ text: value, kind: decodeContent(text).kind })
          : value,
      ),
    changeContent: (value: NoteContent) => change(encodeContent(value)),
    status,
    error,
    conflict,
    recovery,
    recover,
    discard,
    flush,
    resolve: (value: string) =>
      resolve(
        block
          ? encodeContent({ text: value, kind: decodeContent(text).kind })
          : value,
      ),
    resolveContent: (value: NoteContent) => resolve(encodeContent(value)),
    useLatest,
    endList,
    storageWarning,
  };
}
