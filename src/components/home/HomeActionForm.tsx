import { useState } from "react";
import { homeDateLabel, nextHomeDate } from "../../lib/homeSchedule";
import type {
  HomeData,
  HomeEvent,
  HomeItem,
  HomeOccurrence,
  HomePlan,
} from "../../lib/homeTypes";
import { HomeForm, NumberField, TextField, type HomeSave } from "./HomeForm";
export type HomeAction =
  | {
      kind: "complete" | "skip" | "reschedule";
      plan: HomePlan;
      occurrence: HomeOccurrence;
    }
  | { kind: "stock"; item: HomeItem; reason: "receipt" | "count" | "use" }
  | { kind: "correct"; event: HomeEvent };
export function HomeActionForm({
  action,
  data,
  today,
  save,
  close,
}: {
  action: HomeAction;
  data: HomeData;
  today: string;
  save: HomeSave;
  close: () => void;
}) {
  const plan = "plan" in action ? action.plan : undefined;
  const occurrence = "occurrence" in action ? action.occurrence : undefined;
  const item =
    "item" in action
      ? action.item
      : data.items.find((i) => i.id === plan?.item_id);
  const [date, setDate] = useState(
    action.kind === "reschedule" ? occurrence?.due_date || today : today,
  );
  const [note, setNote] = useState("");
  const [cost, setCost] = useState("");
  const [quantity, setQuantity] = useState(
    Number(
      plan?.kind === "restock"
        ? plan.quantity
        : plan?.kind === "stocktake" ||
            (action.kind === "stock" && action.reason === "count")
          ? item?.balance || 0
          : 1,
    ),
  );
  const [supplies, setSupplies] = useState(
    data.supplies
      .filter((s) => s.plan_id === plan?.id)
      .map((s) => ({ item_id: s.item_id, quantity: Number(s.quantity) })),
  );
  const [correctionItem, setCorrectionItem] = useState("");
  const [delta, setDelta] = useState(0);
  const next =
    plan && occurrence && date
      ? nextHomeDate(plan, occurrence, date, action.kind === "skip")
      : null;
  const title =
    action.kind === "reschedule"
      ? "Reschedule this occurrence"
      : action.kind === "skip"
        ? "Skip this occurrence"
        : action.kind === "stock"
          ? `${action.reason === "receipt" ? "Receive" : action.reason === "count" ? "Count" : "Use"} ${item?.name}`
          : action.kind === "correct"
            ? "Add a history correction"
            : `Complete ${plan?.title}`;
  return (
    <HomeForm
      title={title}
      operation={action.kind}
      save={save}
      close={close}
      label={action.kind === "complete" ? "Confirm completion" : "Save"}
      payload={() => {
        if (action.kind === "reschedule")
          return {
            id: plan!.id,
            version: plan!.version,
            occurrence_version: occurrence!.version,
            due_date: date,
          };
        const shared = {
          performed_on: date,
          note,
          cost,
          currency: data.settings!.currency,
        };
        if (action.kind === "stock")
          return {
            ...shared,
            id: item!.id,
            version: item!.version,
            reason: action.reason,
            quantity,
          };
        if (action.kind === "correct")
          return {
            ...shared,
            id: action.event.id,
            supplies: correctionItem
              ? [
                  {
                    item_id: correctionItem,
                    version: data.items.find((i) => i.id === correctionItem)!
                      .version,
                    quantity: delta,
                  },
                ]
              : [],
          };
        return {
          ...shared,
          id: occurrence!.id,
          version: occurrence!.version,
          plan_version: plan!.version,
          item_version: item?.version,
          quantity,
          supplies,
        };
      }}
    >
      <label>
        {action.kind === "reschedule" ? "New due date" : "Performed on"}
        <input
          type="date"
          value={date}
          required
          max={action.kind === "reschedule" ? undefined : today}
          min="1900-01-01"
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {(action.kind === "stock" ||
        (action.kind === "complete" &&
          ["restock", "stocktake"].includes(plan!.kind))) && (
        <NumberField
          label={`${action.kind === "stock" && action.reason === "use" ? "Quantity used" : plan?.kind === "stocktake" || (action.kind === "stock" && action.reason === "count") ? "Physical count" : "Quantity received"} (${item?.unit})`}
          value={quantity}
          set={setQuantity}
        />
      )}
      {action.kind === "complete" &&
        plan?.kind === "maintenance" &&
        supplies.map((s, index) => {
          const supply = data.items.find((i) => i.id === s.item_id);
          return (
            <div key={s.item_id}>
              <NumberField
                label={`${supply?.name} used (${supply?.unit})`}
                value={s.quantity}
                set={(v) =>
                  setSupplies((old) =>
                    old.map((x, j) =>
                      j === index ? { ...x, quantity: v } : x,
                    ),
                  )
                }
              />
              <p
                className={
                  Number(supply?.balance) < s.quantity ? "error" : "muted"
                }
              >
                {supply?.balance} currently in stock. Confirm actual usage.
              </p>
            </div>
          );
        })}
      {action.kind === "correct" && (
        <>
          <p className="muted">
            Add an explanation and, optionally, a signed stock adjustment. This
            preserves the original event and does not undo its schedule. Cost
            below is a signed-off replacement amount described in your note, not
            an automatic accounting total.
          </p>
          <label>
            Supply to adjust
            <select
              value={correctionItem}
              onChange={(e) => setCorrectionItem(e.target.value)}
            >
              <option value="">Note only</option>
              {data.items
                .filter((i) => i.kind === "supply" && !i.archived_at)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </select>
          </label>
          {correctionItem && (
            <NumberField
              label="Stock adjustment (+ adds, − removes)"
              min={-99999999999}
              value={delta}
              set={setDelta}
            />
          )}
        </>
      )}
      {action.kind !== "reschedule" &&
        (action.kind === "complete" ? (
          <details className="home-optional-fields">
            <summary>Add note or cost</summary>
            <label>
              Service note
              <textarea
                maxLength={5000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <TextField
              label={`Actual cost (${data.settings!.currency}, optional)`}
              type="number"
              value={cost}
              set={setCost}
            />
          </details>
        ) : (
          <>
            <label>
              {action.kind === "skip" || action.kind === "correct"
                ? "Reason (required)"
                : "Service note"}
              <textarea
                required={action.kind === "skip" || action.kind === "correct"}
                maxLength={5000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {action.kind !== "skip" && (
              <TextField
                label={`Actual cost (${data.settings!.currency}, optional)`}
                type="number"
                value={cost}
                set={setCost}
              />
            )}
          </>
        ))}
      {plan && action.kind !== "reschedule" && (
        <p className="home-notice">
          {next
            ? `Next due: ${homeDateLabel(next)}${plan.repeat_mode === "fixed" ? " · original calendar anchor preserved" : ""}`
            : plan.kind === "restock" &&
                action.kind === "complete" &&
                quantity < Number(plan.quantity)
              ? `${Number(plan.quantity) - quantity} still to receive; plan remains open.`
              : "No further occurrence scheduled."}
        </p>
      )}
    </HomeForm>
  );
}
