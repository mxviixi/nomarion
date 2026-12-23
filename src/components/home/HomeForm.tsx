import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNoteNavigation } from "../../lib/noteNavigation";
import { homeError } from "../../lib/home";
import type { HomeOperation, HomePayload } from "../../lib/homeTypes";
export type HomeSave = (
  request: string,
  operation: HomeOperation,
  data: HomePayload,
) => Promise<void>;
export function HomeForm({
  title,
  children,
  operation,
  payload,
  save,
  close,
  label = "Save",
  dirty = true,
}: {
  title: string;
  children: ReactNode;
  operation: HomeOperation;
  payload: () => HomePayload;
  save: HomeSave;
  close: () => void;
  label?: string;
  dirty?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const retry = useRef<{ body: string; id: string } | null>(null);
  const pending = useRef(dirty);
  pending.current = dirty;
  const guard = useNoteNavigation();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(
    () =>
      guard.register({
        dirty: () => pending.current,
        flush: async () => !pending.current,
        discard: () => {
          pending.current = false;
        },
      }),
    [guard.register],
  );
  function cancel() {
    if (!busy && (!dirty || window.confirm("Discard unsaved changes?"))) {
      pending.current = false;
      close();
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = payload();
      const body = JSON.stringify(data);
      if (retry.current?.body !== body)
        retry.current = { body, id: crypto.randomUUID() };
      await save(retry.current.id, operation, data);
      pending.current = false;
      close();
    } catch (e) {
      setError(homeError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="home-dialog"
      aria-labelledby="home-form-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="home-form-title">{title}</h2>
          <button
            type="button"
            className="secondary"
            aria-label="Close form"
            onClick={cancel}
            disabled={busy}
          >
            ×
          </button>
        </header>
        <fieldset disabled={busy}>{children}</fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="secondary"
            onClick={cancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button disabled={busy}>
            {busy ? "Saving…" : error ? `Retry ${label.toLowerCase()}` : label}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
export function TextField({
  label,
  value,
  set,
  type = "text",
  required = false,
  maxLength = 200,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  type?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        step={type === "number" ? "0.01" : undefined}
        min={type === "number" ? 0 : undefined}
        value={value}
        onChange={(e) => set(e.target.value)}
        required={required}
        maxLength={maxLength}
      />
    </label>
  );
}
export function NumberField({
  label,
  value,
  set,
  min = 0,
  step = "0.001",
}: {
  label: string;
  value: number;
  set: (v: number) => void;
  min?: number;
  step?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={99999999999}
        step={step}
        value={value}
        onChange={(e) =>
          set(e.target.value === "" ? 0 : Number(e.target.value))
        }
        required
      />
    </label>
  );
}
