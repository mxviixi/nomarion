import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useBlocker } from "react-router-dom";

type PendingEdit = {
  dirty: () => boolean;
  flush: () => Promise<boolean>;
  discard: () => void;
};
type Guard = {
  isLeaving: () => boolean;
  register: (edit: PendingEdit) => () => void;
  run: (action: () => void | Promise<void>) => Promise<void>;
};
const Context = createContext<Guard>({
  isLeaving: () => false,
  register: () => () => {},
  run: async (action) => {
    await action();
  },
});
export const useNoteNavigation = () => useContext(Context);

export function NoteNavigationProvider({ children }: { children: ReactNode }) {
  const edits = useRef(new Set<PendingEdit>());
  const busy = useRef(false);
  const leaving = useRef(false);
  const [pending, setPending] = useState<{
    action: () => void | Promise<void>;
    cancel?: () => void;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const isDirty = useCallback(
    () => [...edits.current].some((edit) => edit.dirty()),
    [],
  );
  const blocker = useBlocker(isDirty);
  const flush = useCallback(async () => {
    const results = await Promise.all(
      [...edits.current].map((edit) => edit.flush()),
    );
    return results.every(Boolean) && !isDirty();
  }, [isDirty]);
  const run = useCallback(
    async (action: () => void | Promise<void>) => {
      if (busy.current) return;
      busy.current = true;
      leaving.current = true;
      try {
        if (await flush()) await action();
        else setPending({ action });
      } finally {
        busy.current = false;
        leaving.current = false;
      }
    },
    [flush],
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let active = true;
    leaving.current = true;
    void flush().then((ok) => {
      if (!active) return;
      if (ok) blocker.proceed();
      else
        setPending({
          action: () => blocker.proceed(),
          cancel: () => blocker.reset(),
        });
    });
    return () => {
      active = false;
      leaving.current = false;
    };
  }, [blocker, flush]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (isDirty()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [isDirty]);
  useEffect(() => {
    if (pending) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pending]);
  const register = useCallback((edit: PendingEdit) => {
    edits.current.add(edit);
    return () => {
      edits.current.delete(edit);
    };
  }, []);
  function stay() {
    pending?.cancel?.();
    setPending(null);
  }
  return (
    <Context.Provider
      value={{ register, run, isLeaving: () => leaving.current }}
    >
      {children}
      <dialog
        className="notes-leave-dialog"
        ref={dialog}
        aria-labelledby="notes-leave-title"
        onCancel={(event) => {
          event.preventDefault();
          stay();
        }}
      >
        <h2 id="notes-leave-title">Your changes haven’t saved yet</h2>
        <p>
          Stay to review and save the form, retry pending saves, or discard unsaved changes
          before leaving.
        </p>
        <div className="notes-actions">
          <button autoFocus onClick={stay} disabled={saving}>
            Stay here
          </button>
          <button
            className="secondary"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              leaving.current = true;
              void flush()
                .then(async (ok) => {
                  if (ok) {
                    const action = pending?.action;
                    setPending(null);
                    await action?.();
                  }
                })
                .finally(() => {
                  setSaving(false);
                  leaving.current = false;
                });
            }}
          >
            {saving ? "Saving…" : "Retry saving"}
          </button>
          <button
            className="secondary"
            disabled={saving}
            onClick={() => {
              edits.current.forEach((edit) => edit.discard());
              const action = pending?.action;
              setPending(null);
              void action?.();
            }}
          >
            Discard and leave
          </button>
        </div>
      </dialog>
    </Context.Provider>
  );
}
