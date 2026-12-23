import { useState } from "react";
import {
  homeKinds,
  type HomeData,
  type HomeItem,
  type HomePlan,
} from "../../lib/homeTypes";
import { HomeForm, NumberField, TextField, type HomeSave } from "./HomeForm";
export function HomePlanForm({
  plan,
  item,
  data,
  members,
  today,
  save,
  close,
}: {
  plan?: HomePlan;
  item?: HomeItem;
  data: HomeData;
  members: { id: string; name: string }[];
  today: string;
  save: HomeSave;
  close: () => void;
}) {
  const occurrence = data.occurrences.find((o) => o.plan_id === plan?.id);
  const [value, setValue] = useState({
    kind: plan?.kind || (item?.kind === "supply" ? "restock" : "maintenance"),
    title:
      plan?.title || (item?.kind === "supply" ? `Restock ${item.name}` : ""),
    item_id: plan?.item_id || item?.id || "",
    location: plan?.location || item?.location || "",
    instructions: plan?.instructions || "",
    assignee:
      plan?.assignee && members.some((m) => m.id === plan.assignee)
        ? plan.assignee
        : "",
    repeat_unit: plan?.repeat_unit || "none",
    repeat_every: plan?.repeat_every || 1,
    repeat_mode: plan?.repeat_mode || "completion",
    due_date: occurrence?.due_date || today,
    quantity: Number(
      plan?.quantity ||
        (item ? Math.max(1, Number(item.target) - Number(item.balance)) : 1),
    ),
  });
  const [supplies, setSupplies] = useState(
    data.supplies
      .filter((s) => s.plan_id === plan?.id)
      .map((s) => ({ item_id: s.item_id, quantity: Number(s.quantity) })),
  );
  const [dirty, setDirty] = useState(false);
  function set(key: keyof typeof value, v: string | number) {
    setDirty(true);
    setValue((old) => ({ ...old, [key]: v }));
  }
  return (
    <HomeForm
      title={plan ? "Edit this and future work" : "Add a task"}
      operation="plan_save"
      save={save}
      close={close}
      dirty={dirty}
      payload={() => ({
        ...value,
        id: plan?.id,
        version: plan?.version,
        supplies: value.kind === "maintenance" ? supplies : [],
      })}
    >
      <div className="home-form-grid home-form-essentials">
        <TextField
          label="Task"
          value={value.title}
          set={(v) => set("title", v)}
          required
        />
        <TextField
          label="Due date (optional)"
          type="date"
          value={value.due_date}
          set={(v) => set("due_date", v)}
          required={value.repeat_unit !== "none"}
        />
        <label>
          Repeat
          <select
            value={value.repeat_unit}
            disabled={value.kind === "restock"}
            onChange={(e) => set("repeat_unit", e.target.value)}
          >
            <option value="none">Does not repeat</option>
            <option value="days">Days</option>
            <option value="weeks">Weeks</option>
            <option value="months">Months</option>
            <option value="years">Years / annual</option>
          </select>
        </label>
      </div>
      <details
        className="home-optional-fields"
        open={!!plan || !!item || value.kind !== "maintenance"}
      >
        <summary>More details</summary>
        <div className="home-form-grid">
          <label>
            Task type
            <select
              value={value.kind}
              onChange={(e) => {
                set("kind", e.target.value);
                if (e.target.value === "restock") set("repeat_unit", "none");
              }}
            >
              {Object.entries(homeKinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Linked item
            <select
              value={value.item_id}
              required={["stocktake", "restock"].includes(value.kind)}
              onChange={(e) => set("item_id", e.target.value)}
            >
              <option value="">No linked item</option>
              {data.items
                .filter(
                  (i) =>
                    !i.archived_at &&
                    (!["stocktake", "restock"].includes(value.kind) ||
                      i.kind === "supply"),
                )
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </select>
          </label>
          <TextField
            label="Location"
            value={value.location}
            set={(v) => set("location", v)}
          />
          <label>
            Assigned to
            <select
              value={value.assignee}
              onChange={(e) => set("assignee", e.target.value)}
            >
              <option value="">Anyone</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {value.repeat_unit !== "none" && (
            <>
              <NumberField
                label="Repeat every"
                step="1"
                min={1}
                value={value.repeat_every}
                set={(v) => set("repeat_every", v)}
              />
              <label>
                Repeat timing
                <select
                  value={value.repeat_mode}
                  onChange={(e) => set("repeat_mode", e.target.value)}
                >
                  <option value="completion">After completion</option>
                  <option value="fixed">Fixed calendar</option>
                </select>
              </label>
            </>
          )}
          {value.kind === "restock" && (
            <NumberField
              label="Quantity to receive"
              min={0.001}
              value={value.quantity}
              set={(v) => set("quantity", v)}
            />
          )}
        </div>
        <label>
          Instructions
          <textarea
            value={value.instructions}
            maxLength={5000}
            onChange={(e) => set("instructions", e.target.value)}
          />
        </label>
        {value.kind === "maintenance" && (
          <section className="home-supply-editor">
            <h3>Supplies used</h3>
            {supplies.map((s, index) => (
              <div className="home-supply-line" key={index}>
                <label>
                  Supply
                  <select
                    required
                    value={s.item_id}
                    onChange={(e) => {
                      setDirty(true);
                      setSupplies((old) =>
                        old.map((x, j) =>
                          j === index ? { ...x, item_id: e.target.value } : x,
                        ),
                      );
                    }}
                  >
                    <option value="">Choose supply</option>
                    {data.items
                      .filter((i) => i.kind === "supply" && !i.archived_at)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} ({i.unit})
                        </option>
                      ))}
                  </select>
                </label>
                <NumberField
                  label="Quantity"
                  value={s.quantity}
                  min={0.001}
                  set={(v) => {
                    setDirty(true);
                    setSupplies((old) =>
                      old.map((x, j) =>
                        j === index ? { ...x, quantity: v } : x,
                      ),
                    );
                  }}
                />
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Remove supply ${index + 1}`}
                  onClick={() => {
                    setDirty(true);
                    setSupplies((old) => old.filter((_, j) => j !== index));
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="secondary"
              disabled={supplies.length >= 30}
              onClick={() => {
                setDirty(true);
                setSupplies((old) => [...old, { item_id: "", quantity: 1 }]);
              }}
            >
              Add supply
            </button>
          </section>
        )}
      </details>
      <p className="muted">
        Reminders appear here when you open Home. No email or push
        notifications. Confirm service intervals against your equipment
        instructions.
      </p>
      {plan && (
        <p className="muted">
          This updates the current occurrence and future repeats. The due date
          becomes the new recurrence anchor. Completed history stays intact. Use
          Reschedule for a single occurrence.
        </p>
      )}
    </HomeForm>
  );
}
