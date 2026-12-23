import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import {
  categories,
  firstDay,
  frequencies,
  intervalLabel,
  lastDay,
  nextDate,
  parseAmount,
  type Interval,
  type Transaction,
  type Unit,
} from "../lib/recurringFinance";

type EditorProps = {
  item: Transaction;
  connected: boolean;
  readOnlyOwner?: string;
  pending: boolean;
  failure: "failed" | "conflict" | null;
  onReload: () => void;
  onSave: (item: Transaction) => void;
  onRemove: () => void;
  onClose: () => void;
};

export function RecurringTransactionEditor({
  item,
  connected,
  readOnlyOwner,
  pending,
  failure,
  onReload,
  onSave,
  onRemove,
  onClose,
}: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(
    null,
  );
  const [kind, setKind] = useState(item.kind);
  const label = intervalLabel(item.interval);
  const [frequency, setFrequency] = useState(
    label in frequencies ? label : "Custom",
  );
  const [confirm, setConfirm] = useState(false);
  const [hasEnd, setHasEnd] = useState(Boolean(item.end));
  const custom = item.interval.unit === "twiceMonthly" ? null : item.interval;
  const wasConfirming = useRef(false);
  useLayoutEffect(() => {
    if (wasConfirming.current && !confirm) deleteButton.current?.focus();
    wasConfirming.current = confirm;
  }, [confirm]);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    name.current?.focus();
    return () => element.close();
  }, []);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm || pending || readOnlyOwner) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    function invalid(field: string, message: string) {
      setError({ field, message });
      (form.elements.namedItem(field) as HTMLInputElement).focus();
    }
    const cents = parseAmount(String(values.get("amount")));
    if (cents === null)
      return invalid(
        "amount",
        "Enter $0.01 to $99,999,999.99 using at most two decimal places.",
      );
    if (
      frequency === "Custom" &&
      !/^[1-9]\d{0,2}$/.test(String(values.get("every")))
    )
      return invalid("every", "Enter a whole number from 1 to 999.");
    const interval: Interval =
      frequency === "Custom"
        ? {
            unit: values.get("unit") as Unit,
            every: Number(values.get("every")),
          }
        : frequencies[frequency as keyof typeof frequencies];
    const start = String(values.get("start"));
    const end = hasEnd ? String(values.get("end")) : undefined;
    if (end && end < start)
      return invalid("end", "The end date must be on or after the start date.");
    const first = nextDate({ start, end, interval }, start);
    if (!first || first > lastDay)
      return invalid(
        "start",
        "Choose a date range that includes the 1st or 15th of a month.",
      );
    onSave({
      ...item,
      kind,
      interval,
      name: String(values.get("name")).trim(),
      cents,
      category: values.get("category") as Transaction["category"],
      start,
      end,
      paused: values.has("paused"),
    });
  }
  return (
    <dialog
      ref={dialog}
      className="rec-editor"
      aria-labelledby="editor-title"
      onCancel={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        if (confirm) {
          event.preventDefault();
          setConfirm(false);
        } else onClose();
      }}
    >
      <header>
        <h2 id="editor-title">
          {readOnlyOwner
            ? "Transaction details"
            : item.id
              ? "Edit transaction"
              : "Add transaction"}
        </h2>
        <button
          className="rec-icon"
          onClick={onClose}
          disabled={pending}
          aria-label="Close editor"
        >
          <X size={20} />
        </button>
      </header>
      {readOnlyOwner && <p>Only {readOnlyOwner} can edit this schedule.</p>}
      <form
        aria-busy={pending}
        onSubmit={save}
        hidden={confirm}
        onChange={() => setError(null)}
        autoComplete="off"
      >
        <fieldset className="rec-inputs" disabled={pending || !!readOnlyOwner}>
          <div
            className="rec-switch"
            role="group"
            aria-label="Transaction type"
          >
            {(["Expense", "Income"] as const).map((value) => (
              <button
                type="button"
                aria-pressed={value === kind}
                key={value}
                onClick={() => setKind(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <label>
            Transaction name
            <input
              name="name"
              ref={name}
              defaultValue={item.name}
              required
              pattern=".*\S.*"
              maxLength={80}
              placeholder={kind === "Income" ? "e.g. Salary" : "e.g. Rent"}
            />
          </label>
          <div className="rec-fields">
            <label>
              Amount (USD)
              <input
                name="amount"
                inputMode="decimal"
                aria-invalid={error?.field === "amount"}
                aria-describedby={
                  error?.field === "amount" ? "rec-error" : undefined
                }
                required
                defaultValue={item.cents ? (item.cents / 100).toFixed(2) : ""}
                placeholder="0.00"
              />
            </label>
            <label>
              Category
              <select name="category" defaultValue={item.category}>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Repeats
              <select
                value={frequency}
                onChange={(event) => setFrequency(event.target.value)}
              >
                {[...Object.keys(frequencies), "Custom"].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <label>
              Start date
              <input
                type="date"
                name="start"
                defaultValue={item.start}
                min={firstDay}
                max={lastDay}
                aria-invalid={error?.field === "start"}
                aria-describedby={
                  error?.field === "start" ? "rec-error" : undefined
                }
                required
              />
            </label>
          </div>
          <fieldset
            className="rec-fields"
            aria-label="Custom interval"
            hidden={frequency !== "Custom"}
            disabled={frequency !== "Custom"}
          >
            <label>
              Every
              <input
                name="every"
                aria-invalid={error?.field === "every"}
                aria-describedby={
                  error?.field === "every" ? "rec-error" : undefined
                }
                inputMode="numeric"
                required
                defaultValue={custom?.every ?? 1}
              />
            </label>
            <label>
              Unit
              <select name="unit" defaultValue={custom?.unit ?? "months"}>
                {["days", "weeks", "months", "years"].map((unit) => (
                  <option key={unit}>{unit}</option>
                ))}
              </select>
            </label>
          </fieldset>
          {frequency === "Twice monthly" && (
            <small>
              On the 1st and 15th, starting on or after the start date.
            </small>
          )}
          <label className="rec-check">
            <input
              type="checkbox"
              checked={hasEnd}
              onChange={(event) => setHasEnd(event.target.checked)}
            />
            Set an end date
          </label>
          <label hidden={!hasEnd}>
            End date (inclusive)
            <input
              type="date"
              name="end"
              disabled={!hasEnd}
              required={hasEnd}
              min={firstDay}
              max={lastDay}
              defaultValue={item.end ?? ""}
              aria-invalid={error?.field === "end"}
              aria-describedby={
                error?.field === "end" ? "rec-error" : undefined
              }
            />
          </label>
          {item.id && (
            <label className="rec-check">
              <input
                type="checkbox"
                name="paused"
                defaultChecked={item.paused}
              />{" "}
              Pause this schedule in all months
            </label>
          )}
        </fieldset>
        {error && (
          <div id="rec-error" role="alert">
            {error.message}
          </div>
        )}
        {!readOnlyOwner && (
          <small>
            {item.id && "Edits apply to the whole schedule. "}
            {connected
              ? "Visible to your household. Enter each shared payment once. Saved profile totals stay unchanged."
              : "Local preview only. Changes reset when you leave or reload."}
          </small>
        )}
        <footer>
          {item.id && !readOnlyOwner && (
            <button
              type="button"
              disabled={pending || failure === "conflict"}
              ref={deleteButton}
              className="rec-icon"
              aria-label="Delete transaction"
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            className="secondary"
            onClick={onClose}
          >
            {readOnlyOwner ? "Close" : "Cancel"}
          </button>
          {!readOnlyOwner && (
            <button
              disabled={pending || failure === "conflict"}
              className="primary"
            >
              {pending
                ? "Saving…"
                : item.id
                  ? "Save changes"
                  : "Add transaction"}
            </button>
          )}
        </footer>
      </form>
      {confirm && (
        <div className="rec-confirm">
          <p role="alert">Delete “{item.name}” and all its scheduled dates?</p>
          <footer>
            <button
              type="button"
              className="secondary"
              disabled={pending}
              autoFocus
              onClick={() => setConfirm(false)}
            >
              Keep transaction
            </button>
            <button
              disabled={pending || failure === "conflict"}
              type="button"
              className="primary"
              onClick={onRemove}
            >
              {pending ? "Deleting…" : "Delete"}
            </button>
          </footer>
        </div>
      )}
      {failure && (
        <div className="rec-failure" role="alert">
          {failure === "conflict" ? (
            <>
              This schedule changed or was deleted elsewhere. Your draft can’t
              overwrite it.
              <button className="secondary" type="button" onClick={onReload}>
                Discard draft and reload
              </button>
            </>
          ) : (
            "Couldn’t confirm the change. Your draft is still here. Try again."
          )}
        </div>
      )}
    </dialog>
  );
}
