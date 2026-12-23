import { useState } from "react";
import type { HomeItem } from "../../lib/homeTypes";
import { HomeForm, NumberField, TextField, type HomeSave } from "./HomeForm";
export function HomeItemForm({
  item,
  initialKind = "thing",
  save,
  close,
}: {
  item?: HomeItem;
  initialKind?: HomeItem["kind"];
  save: HomeSave;
  close: () => void;
}) {
  const [value, setValue] = useState({
    kind: item?.kind || initialKind,
    name: item?.name || "",
    location: item?.location || "",
    category: item?.category || "",
    unit: item?.unit || "each",
    balance: 0,
    minimum: Number(item?.minimum || 0),
    target: Number(item?.target || 0),
    lead_days: item?.lead_days || 0,
    model: item?.model || "",
    serial: item?.serial || "",
    purchased_on: item?.purchased_on || "",
    warranty_until: item?.warranty_until || "",
    product_url: item?.product_url || "",
    notes: item?.notes || "",
  });
  const [dirty, setDirty] = useState(false);
  function set<K extends keyof typeof value>(key: K, v: (typeof value)[K]) {
    setDirty(true);
    setValue((old) => ({ ...old, [key]: v }));
  }
  return (
    <HomeForm
      title={item ? "Edit item" : "Add item"}
      operation="item_save"
      save={save}
      close={close}
      dirty={dirty}
      payload={() => ({ ...value, id: item?.id, version: item?.version })}
    >
      <div className="home-form-grid">
        <label>
          Type
          <select
            value={value.kind}
            disabled={!!item}
            onChange={(e) => set("kind", e.target.value as HomeItem["kind"])}
          >
            <option value="thing">Thing · appliance, tool or belonging</option>
            <option value="supply">Supply · something you replenish</option>
          </select>
        </label>
        <TextField
          label="Name"
          value={value.name}
          set={(v) => set("name", v)}
          required
        />
        <TextField
          label="Location"
          value={value.location}
          set={(v) => set("location", v)}
        />
        <TextField
          label="Category"
          value={value.category}
          set={(v) => set("category", v)}
          maxLength={100}
        />
        {value.kind === "supply" ? (
          <>
            <label>
              Counting unit
              <input
                value={value.unit}
                disabled={!!item}
                required
                maxLength={40}
                onChange={(e) => set("unit", e.target.value)}
              />
            </label>
            {!item && (
              <NumberField
                label="Starting quantity"
                value={value.balance}
                set={(v) => set("balance", v)}
              />
            )}
            <NumberField
              label="Low-stock threshold"
              value={value.minimum}
              set={(v) => set("minimum", v)}
            />
            <NumberField
              label="Target stock"
              value={value.target}
              min={value.minimum}
              set={(v) => set("target", v)}
            />
            <NumberField
              label="Purchase lead time (days)"
              step="1"
              value={value.lead_days}
              set={(v) => set("lead_days", v)}
            />
          </>
        ) : (
          <>
            <TextField
              label="Make / model"
              value={value.model}
              set={(v) => set("model", v)}
            />
            <TextField
              label="Serial number"
              value={value.serial}
              set={(v) => set("serial", v)}
            />
            <TextField
              label="Purchase date"
              type="date"
              value={value.purchased_on}
              set={(v) => set("purchased_on", v)}
            />
            <TextField
              label="Warranty ends"
              type="date"
              value={value.warranty_until}
              set={(v) => set("warranty_until", v)}
            />
          </>
        )}
        <TextField
          label="Product or manual URL"
          type="url"
          value={value.product_url}
          set={(v) => set("product_url", v)}
          maxLength={2000}
        />
      </div>
      <label>
        Notes
        <textarea
          value={value.notes}
          maxLength={5000}
          onChange={(e) => set("notes", e.target.value)}
        />
      </label>
      {value.kind === "supply" && (
        <p className="muted">
          Count in one unit consistently. Receiving a pack of four means
          entering 4 individual units. Use Receive or Count to change existing
          stock.
        </p>
      )}
    </HomeForm>
  );
}
