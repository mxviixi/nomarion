import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Box, Check, Wrench } from "lucide-react";
import { homeDateLabel } from "../../lib/homeSchedule";
import {
  homeKinds,
  type HomeData,
  type HomeItem,
  type HomePlan,
} from "../../lib/homeTypes";
import type { HomeEditor } from "./types";
export type HomeViewProps = {
  data: HomeData;
  basePath: string;
  today: string;
  members: { id: string; name: string }[];
  setEditor: (editor: HomeEditor) => void;
};
export function HomePlanRow({
  p,
  due,
  projected = false,
  data,
  basePath,
  today,
  members,
  setEditor,
}: HomeViewProps & { p: HomePlan; due?: string | null; projected?: boolean }) {
  const location = useLocation();
  const o = data!.occurrences.find((o) => o.plan_id === p.id);
  const date = due === undefined ? o?.due_date || null : due;
  const missing = data!.supplies
    .filter((s) => s.plan_id === p.id)
    .some(
      (s) =>
        Number(data!.items.find((i) => i.id === s.item_id)?.balance || 0) <
        Number(s.quantity),
    );
  return (
    <article className="home-row" key={`${p.id}:${date}:${projected}`}>
      <div className="home-row-icon">
        <Wrench size={20} />
      </div>
      <div className="home-row-main">
        <Link
          to={`${basePath}/maintenance/${p.id}`}
          state={{ back: location.pathname + location.search }}
        >
          {p.title}
        </Link>
        <p>
          {homeKinds[p.kind]}
          {p.location && ` · ${p.location}`} ·{" "}
          {members.find((m) => m.id === p.assignee)?.name || "Anyone"}
          {p.paused && " · Paused"}
          {projected &&
            (p.repeat_mode === "completion" ? " · Estimated" : " · Planned")}
        </p>
        {missing && (
          <small className="home-warning">
            Supplies needed before completion
          </small>
        )}
      </div>
      <span
        className={
          date && date < today && !projected
            ? "home-badge overdue"
            : "home-badge"
        }
      >
        {homeDateLabel(date)}
      </span>
      {!projected && o && !p.paused && !p.archived_at && (
        <button
          className="secondary home-complete"
          aria-label={`Complete ${p.title}`}
          onClick={() =>
            setEditor({ kind: "complete", plan: p, occurrence: o })
          }
        >
          <Check size={16} />
          <span>Complete</span>
        </button>
      )}
    </article>
  );
}
export function HomeStockRow({
  i,
  data,
  basePath,
  setEditor,
}: HomeViewProps & { i: HomeItem }) {
  const location = useLocation();
  const activePlans = data.plans.filter((p) => !p.archived_at);
  const restock = activePlans.find(
    (p) => p.kind === "restock" && p.item_id === i.id,
  );
  return (
    <article className="home-row" key={i.id}>
      <div className="home-row-icon">
        <Box size={20} />
      </div>
      <div className="home-row-main">
        <Link
          to={`${basePath}/inventory/${i.id}`}
          state={{ back: location.pathname + location.search }}
        >
          {i.name}
        </Link>
        <p>
          {i.location || "No location"}
          {i.kind === "supply" && ` · ${i.balance} ${i.unit} in stock`}
        </p>
      </div>
      {i.kind === "supply" &&
        Number(i.balance) <= Number(i.minimum) &&
        !i.archived_at && (
          <>
            <span className="home-badge overdue">
              {Number(i.balance) === 0 ? "Out of stock" : "Low stock"}
            </span>
            {restock ? (
              <Link
                className="home-text-link"
                to={`${basePath}/maintenance/${restock.id}`}
              >
                Restock task <ArrowRight size={14} />
              </Link>
            ) : (
              <button
                className="secondary"
                onClick={() => setEditor({ kind: "plan", item: i })}
              >
                Add restock task
              </button>
            )}
          </>
        )}
    </article>
  );
}
