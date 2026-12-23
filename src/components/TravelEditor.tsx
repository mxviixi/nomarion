import { useEffect, useRef, useState } from "react";
import { useNoteNavigation } from "../lib/noteNavigation";
import {
  travelDate,
  travelError,
  validateTrip,
  type Trip,
  type TravelItem,
} from "../lib/travel";

export type TravelMember = { id: string; name: string };
export function TravelEditor({
  initial,
  members,
  save,
  close,
}: {
  initial: Trip;
  members: TravelMember[];
  save(trip: Trip): Promise<void>;
  close(): void;
}) {
  const [draft, setDraft] = useState(() => ({
    ...structuredClone(initial),
    participant_ids: initial.participant_ids.filter((id) =>
      members.some((m) => m.id === id),
    ),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const dirty = useRef(false);
  const saving = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { register } = useNoteNavigation();
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(
    () =>
      register({
        dirty: () => dirty.current || saving.current,
        flush: async () => !dirty.current && !saving.current,
        discard: () => {
          dirty.current = false;
        },
      }),
    [register],
  );
  function update(patch: Partial<Trip>) {
    dirty.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  }
  function updateItem(id: string, patch: Partial<TravelItem>) {
    update({
      itinerary: draft.itinerary.map((i) =>
        i.id === id ? { ...i, ...patch } : i,
      ),
    });
  }
  async function submit() {
    if (saving.current) return;
    setError("");
    try {
      validateTrip(draft);
      saving.current = true;
      setBusy(true);
      await save(draft);
      dirty.current = false;
      close();
    } catch (e) {
      setError(travelError(e));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="travel-editor">
      <h1 ref={heading} tabIndex={-1}>
        {initial.version ? "Edit trip" : "Plan a trip"}
      </h1>
      <p>Start with a place. Leave dates blank if you’re still deciding.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={busy}>
          <label>
            Trip name
            <input
              autoComplete="off"
              required
              maxLength={120}
              value={draft.title}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <div className="travel-fields">
            <label>
              Departure
              <input
                type="date"
                min="1900-01-01"
                max="2200-12-31"
                value={draft.start_date ?? ""}
                onChange={(e) => update({ start_date: e.target.value || null })}
              />
            </label>
            <label>
              Return
              <input
                type="date"
                min={draft.start_date ?? "1900-01-01"}
                max="2200-12-31"
                value={draft.end_date ?? ""}
                onChange={(e) => update({ end_date: e.target.value || null })}
              />
            </label>
          </div>
          <label>
            Trip time zone
            <input
              required
              list="travel-timezones"
              value={draft.timezone}
              onChange={(e) => update({ timezone: e.target.value })}
            />
          </label>
          <datalist id="travel-timezones">
            {[
              "America/Chicago",
              "America/New_York",
              "America/Los_Angeles",
              "Europe/Lisbon",
              "Europe/London",
              "Europe/Paris",
              "Asia/Tokyo",
              "Australia/Sydney",
              "UTC",
            ].map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <p className="travel-hint">
            Trip dates and itinerary times use this time zone. For travel across
            zones, enter times in this zone and put arrival-local times in the
            booking details.
          </p>
          <fieldset className="travel-travelers">
            <legend>Who’s traveling?</legend>
            {members.map((m) => (
              <label className="travel-check" key={m.id}>
                <input
                  type="checkbox"
                  checked={draft.participant_ids.includes(m.id)}
                  onChange={(e) =>
                    update({
                      participant_ids: e.target.checked
                        ? [...draft.participant_ids, m.id]
                        : draft.participant_ids.filter((id) => id !== m.id),
                    })
                  }
                />
                {m.name}
              </label>
            ))}
          </fieldset>
          <label className="travel-check">
            <input
              type="checkbox"
              checked={draft.shared}
              onChange={(e) => update({ shared: e.target.checked })}
            />
            Share with household
          </label>
          <p className="travel-hint">
            {draft.shared
              ? "Household members can view the whole trip, including booking details. Only you can edit it."
              : "Only you can see this trip. Selecting travelers does not share it."}
          </p>
          <div className="travel-section-heading">
            <h2>Itinerary & bookings</h2>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                update({
                  itinerary: [
                    ...draft.itinerary,
                    {
                      id: crypto.randomUUID(),
                      title: "",
                      date:
                        draft.start_date ??
                        travelDate(
                          Intl.DateTimeFormat().resolvedOptions().timeZone,
                        ),
                      time: "",
                      kind: "activity",
                      details: "",
                    },
                  ],
                })
              }
            >
              Add entry
            </button>
          </div>
          {!draft.itinerary.length && (
            <p>No plans yet. Add a flight, stay or activity.</p>
          )}
          {draft.itinerary.map((item, index) => (
            <fieldset className="travel-entry-editor" key={item.id}>
              <legend>Entry {index + 1}</legend>
              <label>
                Title
                <input
                  required
                  maxLength={120}
                  value={item.title}
                  onChange={(e) =>
                    updateItem(item.id, { title: e.target.value })
                  }
                />
              </label>
              <label>
                Type
                <select
                  value={item.kind}
                  onChange={(e) =>
                    updateItem(item.id, {
                      kind: e.target.value as TravelItem["kind"],
                    })
                  }
                >
                  <option value="activity">Activity</option>
                  <option value="flight">Flight</option>
                  <option value="stay">Stay</option>
                </select>
              </label>
              <div className="travel-fields">
                <label>
                  Date
                  <input
                    required
                    type="date"
                    min={draft.start_date ?? "1900-01-01"}
                    max={draft.end_date ?? "2200-12-31"}
                    value={item.date}
                    onChange={(e) =>
                      updateItem(item.id, { date: e.target.value })
                    }
                  />
                </label>
                <label>
                  Time (optional)
                  <input
                    type="time"
                    value={item.time}
                    onChange={(e) =>
                      updateItem(item.id, { time: e.target.value })
                    }
                  />
                </label>
              </div>
              <label>
                Details or booking reference
                <textarea
                  rows={3}
                  maxLength={3000}
                  value={item.details}
                  onChange={(e) =>
                    updateItem(item.id, { details: e.target.value })
                  }
                />
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  update({
                    itinerary: draft.itinerary.filter((i) => i.id !== item.id),
                  })
                }
              >
                Remove entry {index + 1}
              </button>
            </fieldset>
          ))}
          <div className="travel-section-heading">
            <h2>Packing & preparation</h2>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                update({
                  packing: [
                    ...draft.packing,
                    { id: crypto.randomUUID(), title: "", checked: false },
                  ],
                })
              }
            >
              Add item
            </button>
          </div>
          {draft.packing.map((item, index) => (
            <div className="travel-pack-edit" key={item.id}>
              <label>
                Item {index + 1}
                <input
                  required
                  maxLength={120}
                  value={item.title}
                  onChange={(e) =>
                    update({
                      packing: draft.packing.map((i) =>
                        i.id === item.id ? { ...i, title: e.target.value } : i,
                      ),
                    })
                  }
                />
              </label>
              <button
                type="button"
                className="secondary"
                aria-label={`Remove packing item ${index + 1}`}
                onClick={() =>
                  update({
                    packing: draft.packing.filter((i) => i.id !== item.id),
                  })
                }
              >
                Remove
              </button>
            </div>
          ))}
          {initial.version > 0 && (
            <label className="travel-check">
              <input
                type="checkbox"
                checked={draft.archived}
                onChange={(e) => update({ archived: e.target.checked })}
              />
              Archive trip
            </label>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="travel-error">
            {error}
          </p>
        )}
        {discard ? (
          <div className="travel-discard">
            <p>Discard unsaved changes?</p>
            <button
              type="button"
              className="secondary"
              onClick={() => setDiscard(false)}
            >
              Keep editing
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                dirty.current = false;
                close();
              }}
            >
              Discard changes
            </button>
          </div>
        ) : (
          <div className="travel-editor-actions">
            <button
              disabled={busy}
              type="button"
              className="secondary"
              onClick={() => (dirty.current ? setDiscard(true) : close())}
            >
              Cancel
            </button>
            <button disabled={busy} type="submit">
              {busy ? "Saving…" : "Save trip"}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
