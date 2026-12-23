import type { HomeViewProps } from "./HomeRows";
import type { HomeEvent } from "../../lib/homeTypes";
import { homeDateLabel } from "../../lib/homeSchedule";
export function HomeHistory({
  events,
  data,
  members,
  setEditor,
}: Pick<HomeViewProps, "data" | "members" | "setEditor"> & {
  events: HomeEvent[];
}) {
  return (
    <section className="home-panel">
      <h2>Recent history</h2>
      <p className="muted">
        Latest 100 household events; older history is retained.
      </p>
      {events.length ? (
        events.map((e) => (
          <article className="home-history" key={e.id}>
            <div>
              <strong>{e.title}</strong>
              <p>
                {e.kind === "correct" ? "Correction" : e.kind} ·{" "}
                {homeDateLabel(e.performed_on)} ·{" "}
                {members.find((m) => m.id === e.actor_id)?.name ||
                  "Former member"}
                {e.cost !== null && ` · ${e.currency} ${e.cost}`}
              </p>
              {e.note && <p className="home-prewrap">{e.note}</p>}
              {e.missed > 0 && (
                <p>{e.missed} calendar occurrence(s) missed, not completed.</p>
              )}
              {data!.movements
                .filter((m) => m.event_id === e.id)
                .map((m) => (
                  <small key={m.id}>
                    {Number(m.quantity) >= 0 ? "+" : ""}
                    {m.quantity}{" "}
                    {data!.items.find((i) => i.id === m.item_id)?.unit} ·{" "}
                    {data!.items.find((i) => i.id === m.item_id)?.name}
                    <br />
                  </small>
                ))}
            </div>
            <button
              className="secondary"
              onClick={() => setEditor({ kind: "correct", event: e })}
            >
              Correct
            </button>
          </article>
        ))
      ) : (
        <p>
          No history yet. Completed work and stock changes will appear here.
        </p>
      )}
    </section>
  );
}
