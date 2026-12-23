import { Link } from "react-router-dom";
import { homeDateLabel } from "../../lib/homeSchedule";
import {
  homeKinds,
  type HomeItem,
  type HomePlan,
  type HomeOccurrence,
} from "../../lib/homeTypes";
import type { HomeViewProps } from "./HomeRows";
import { HomePlanRow } from "./HomeRows";
import { HomeHistory } from "./HomeHistory";
type DetailProps = HomeViewProps & {
  busy: boolean;
  change: (
    operation: "item_archive" | "plan_state",
    payload: Record<string, unknown>,
  ) => Promise<void>;
};
export function HomeItemDetail(props: DetailProps & { detailItem: HomeItem }) {
  const { detailItem, data, basePath, setEditor, busy, change, members } =
    props;
  const planRow = (p: HomePlan) => <HomePlanRow key={p.id} {...props} p={p} />;
  const history = (events = data.events) => (
    <HomeHistory
      events={events}
      data={data}
      members={members}
      setEditor={setEditor}
    />
  );
  return (
    <>
      <section className="home-panel">
        <div className="home-detail-heading">
          <div>
            <p className="eyebrow">
              {detailItem.kind}
              {detailItem.archived_at && " · Archived"}
            </p>
            <h2>{detailItem.name}</h2>
            <p>
              {detailItem.location || "No location"} ·{" "}
              {detailItem.category || "Uncategorized"}
            </p>
          </div>
          <button
            className="secondary"
            disabled={!!detailItem.archived_at}
            onClick={() => setEditor({ kind: "item", item: detailItem })}
          >
            Edit item
          </button>
        </div>
        {detailItem.kind === "supply" ? (
          <>
            <p className="home-stock-number">
              {detailItem.balance} <span>{detailItem.unit} in stock</span>
            </p>
            <p>
              Low at {detailItem.minimum} · Target {detailItem.target} ·
              Suggested purchase{" "}
              {Math.max(
                0,
                Number(detailItem.target) - Number(detailItem.balance),
              )}{" "}
              · {detailItem.lead_days} day lead time
            </p>
            <div className="home-actions">
              {(["receipt", "count", "use"] as const).map((reason) => (
                <button
                  key={reason}
                  disabled={!!detailItem.archived_at}
                  className={reason === "receipt" ? "" : "secondary"}
                  onClick={() =>
                    setEditor({
                      kind: "stock",
                      item: detailItem,
                      reason,
                    })
                  }
                >
                  {reason === "receipt"
                    ? "Receive stock"
                    : reason === "count"
                      ? "Physical count"
                      : "Use stock"}
                </button>
              ))}
            </div>
          </>
        ) : (
          <dl className="home-facts">
            <div>
              <dt>Make / model</dt>
              <dd>{detailItem.model || "—"}</dd>
            </div>
            <div>
              <dt>Serial</dt>
              <dd>{detailItem.serial || "—"}</dd>
            </div>
            <div>
              <dt>Purchased</dt>
              <dd>
                {detailItem.purchased_on
                  ? homeDateLabel(detailItem.purchased_on)
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Warranty ends</dt>
              <dd>
                {detailItem.warranty_until
                  ? homeDateLabel(detailItem.warranty_until)
                  : "—"}
              </dd>
            </div>
          </dl>
        )}
        <p className="home-prewrap">{detailItem.notes}</p>
        {/^https?:\/\//.test(detailItem.product_url) && (
          <a href={detailItem.product_url} target="_blank" rel="noreferrer">
            Product / manual ↗
          </a>
        )}
        <div className="home-actions">
          <button
            className="secondary"
            disabled={!!detailItem.archived_at}
            onClick={() => setEditor({ kind: "plan", item: detailItem })}
          >
            Add linked task
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void change("item_archive", {
                id: detailItem.id,
                version: detailItem.version,
                archived: !detailItem.archived_at,
              })
            }
          >
            {detailItem.archived_at ? "Restore item" : "Archive item"}
          </button>
        </div>
      </section>
      <section className="home-panel">
        <h2>Linked tasks</h2>
        {data.plans
          .filter(
            (p) =>
              p.item_id === detailItem.id ||
              data.supplies.some(
                (s) => s.plan_id === p.id && s.item_id === detailItem.id,
              ),
          )
          .map((p) => planRow(p))}
      </section>
      {history(
        data.events.filter(
          (e) =>
            e.item_id === detailItem.id ||
            data.movements.some(
              (m) => m.event_id === e.id && m.item_id === detailItem.id,
            ),
        ),
      )}
    </>
  );
}
export function HomePlanDetail(
  props: DetailProps & {
    detailPlan: HomePlan;
    detailOccurrence?: HomeOccurrence;
  },
) {
  const {
    detailPlan,
    detailOccurrence,
    data,
    basePath,
    setEditor,
    busy,
    change,
    members,
  } = props;
  const history = (events = data.events) => (
    <HomeHistory
      events={events}
      data={data}
      members={members}
      setEditor={setEditor}
    />
  );
  return (
    <>
      <section className="home-panel">
        <p className="eyebrow">
          {homeKinds[detailPlan.kind]}
          {detailPlan.paused && " · Paused"}
          {detailPlan.archived_at && " · Archived"}
        </p>
        <h2>{detailPlan.title}</h2>
        <p>
          {detailPlan.location || "No location"} ·{" "}
          {members.find((m) => m.id === detailPlan.assignee)?.name || "Anyone"}
        </p>
        {detailPlan.item_id && (
          <Link to={`${basePath}/inventory/${detailPlan.item_id}`}>
            {data.items.find((i) => i.id === detailPlan.item_id)?.name}
          </Link>
        )}
        <p className="home-prewrap">
          {detailPlan.instructions || "No instructions added."}
        </p>
        <p>
          {detailPlan.repeat_unit === "none"
            ? "One-off task"
            : `Every ${detailPlan.repeat_every} ${detailPlan.repeat_unit} · ${detailPlan.repeat_mode === "fixed" ? "fixed calendar" : "after completion"}`}
        </p>
        <p>
          Due:{" "}
          {detailOccurrence
            ? homeDateLabel(detailOccurrence.due_date)
            : "Completed"}
          {detailPlan.kind === "restock" &&
            ` · ${detailPlan.quantity} remaining to receive`}
        </p>
        {data.supplies
          .filter((s) => s.plan_id === detailPlan.id)
          .map((s) => {
            const i = data.items.find((i) => i.id === s.item_id);
            return (
              <p key={s.item_id}>
                Uses {s.quantity} {i?.unit} of{" "}
                <Link to={`${basePath}/inventory/${s.item_id}`}>{i?.name}</Link>{" "}
                · {i?.balance} in stock
              </p>
            );
          })}
        <div className="home-actions">
          {detailOccurrence &&
            !detailPlan.archived_at &&
            !detailPlan.paused && (
              <>
                {(["complete", "reschedule", "skip"] as const).map((kind) => (
                  <button
                    key={kind}
                    className={kind === "complete" ? "" : "secondary"}
                    onClick={() =>
                      setEditor({
                        kind,
                        plan: detailPlan,
                        occurrence: detailOccurrence,
                      })
                    }
                  >
                    {kind === "complete"
                      ? "Complete"
                      : kind === "skip"
                        ? "Skip"
                        : "Reschedule"}
                  </button>
                ))}
              </>
            )}
          <button
            className="secondary"
            disabled={!!detailPlan.archived_at}
            onClick={() => setEditor({ kind: "plan", plan: detailPlan })}
          >
            Edit task
          </button>
          <button
            className="secondary"
            disabled={busy || !!detailPlan.archived_at}
            onClick={() =>
              void change("plan_state", {
                id: detailPlan.id,
                version: detailPlan.version,
                paused: !detailPlan.paused,
                archived: false,
              })
            }
          >
            {detailPlan.paused ? "Resume" : "Pause"}
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void change("plan_state", {
                id: detailPlan.id,
                version: detailPlan.version,
                paused: detailPlan.paused,
                archived: !detailPlan.archived_at,
              })
            }
          >
            {detailPlan.archived_at ? "Restore" : "Archive"}
          </button>
        </div>
        <p className="muted">
          Reminders are in-app only. Completing records actual usage; skipped
          work never consumes stock.
        </p>
      </section>
      {history(data.events.filter((e) => e.plan_id === detailPlan.id))}
    </>
  );
}
