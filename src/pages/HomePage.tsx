import type { HomeEditor } from "../components/home/types";
import { HomePlanRow, HomeStockRow } from "../components/home/HomeRows";
import { HomeHistory } from "../components/home/HomeHistory";
import { HomeItemDetail, HomePlanDetail } from "../components/home/HomeDetails";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  Box,
  CalendarDays,
  House,
  Plus,
  Wrench,
} from "lucide-react";
import { useHouseholds } from "../lib/households";
import { useAuth } from "../lib/auth";
import { homeService, homeError } from "../lib/home";
import {
  addHomeDate,
  homeScheduleFrequency,
  homeToday,
  nextHomeDate,
  type HomeScheduleFrequency,
} from "../lib/homeSchedule";
import {
  type HomeData,
  type HomeItem,
  type HomePlan,
  type HomeService,
} from "../lib/homeTypes";
import { HomeItemForm } from "../components/home/HomeItemForm";
import { HomePlanForm } from "../components/home/HomePlanForm";
import { HomeActionForm } from "../components/home/HomeActionForm";
import {
  HomeForm,
  TextField,
  type HomeSave,
} from "../components/home/HomeForm";
import "./home-notes.css";

export function HomePage() {
  const { current, members, loading, error } = useHouseholds();
  const { user } = useAuth();
  if (loading)
    return (
      <main>
        <p role="status">Opening Home…</p>
      </main>
    );
  if (!current || !user)
    return (
      <main>
        <p role="alert">{error || "Choose a household to open Home."}</p>
      </main>
    );
  return (
    <HomeWorkspace
      key={`${user.id}:${current.id}`}
      household={current.id}
      name={current.name}
      members={members.map((m) => ({
        id: m.user_id,
        name: m.profile?.display_name || "Household member",
      }))}
      service={homeService}
    />
  );
}
export function HomeWorkspace({
  household,
  name,
  members,
  service,
  basePath = "/apps/home",
  savedMessage = "Saved to your household.",
}: {
  household: string;
  name: string;
  members: { id: string; name: string }[];
  service: HomeService;
  basePath?: string;
  savedMessage?: string;
}) {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<HomeEditor | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(new Date());
  const request = useRef(0);
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    try {
      const next = await service.load(household);
      if (alive.current && request.current === current) {
        setData(next);
        setError("");
      }
    } catch (e) {
      if (alive.current && current === request.current) {
        setError(homeError(e));
        if (homeError(e).includes("access ended")) {
          setData(null);
          setEditor(null);
        }
      }
    }
  }, [household, service]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const unsubscribe = service.subscribe(household, () => {
      void refresh();
    });
    const focus = () => {
      setClock(new Date());
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = window.setInterval(focus, 15000);
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    window.addEventListener("nomarion-home-updated", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      alive.current = false;
      request.current++;
      unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
      window.removeEventListener("nomarion-home-updated", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh, service, household]);
  const save: HomeSave = async (id, operation, payload) => {
    await service.mutate(household, id, operation, payload);
    if (alive.current) {
      setNotice(savedMessage);
      await refresh();
    }
  };
  async function change(
    operation: "item_archive" | "plan_state",
    payload: Record<string, unknown>,
  ) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await save(crypto.randomUUID(), operation, payload);
    } catch (e) {
      setError(homeError(e));
    } finally {
      setBusy(false);
    }
  }
  const [params, setParams] = useSearchParams();
  const { section = "overview", recordId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    setNotice("");
  }, [location.pathname]);
  const filter = params.get("filter") || "active";
  const search = params.get("q") || "";
  const addRequest = params.get("add");
  const scheduleView =
    params.get("view") === "recurrence" ? "recurrence" : "agenda";
  useEffect(() => {
    if (!data || editor || !addRequest) return;
    if (addRequest === "task") setEditor({ kind: "plan" });
    if (addRequest === "supply")
      setEditor({ kind: "item", initialKind: "supply" });
    setParams(
      (old) => {
        old.delete("add");
        return old;
      },
      { replace: true },
    );
  }, [addRequest, data, editor, setParams]);
  const today = homeToday(data?.settings?.timezone || "UTC", clock);
  const upcoming = addHomeDate(today, "days", 7)!;
  const activeItems = data?.items.filter((i) => !i.archived_at) || [];
  const low = activeItems.filter(
    (i) => i.kind === "supply" && Number(i.balance) <= Number(i.minimum),
  );
  const activePlans =
    data?.plans.filter((p) => !p.archived_at && !p.paused) || [];
  const open = (data?.occurrences || [])
    .filter((o) => activePlans.some((p) => p.id === o.plan_id))
    .sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  function setFilter(value: string) {
    setParams((old) => {
      old.set("filter", value);
      old.delete("page");
      return old;
    });
  }
  const viewProps = { data: data!, basePath, today, members, setEditor };
  const planRow = (p: HomePlan, due?: string | null, projected = false) => (
    <HomePlanRow
      key={`${p.id}:${due}:${projected}`}
      {...viewProps}
      p={p}
      due={due}
      projected={projected}
    />
  );
  const stockRow = (i: HomeItem) => (
    <HomeStockRow key={i.id} {...viewProps} i={i} />
  );
  const scheduleRows = (() => {
    if (!data) return [];
    const end = addHomeDate(today, "days", 90)!;
    const rows = open
      .filter((o) => o.due_date && o.due_date <= end)
      .map((o) => ({
        plan: data.plans.find((p) => p.id === o.plan_id)!,
        date: o.due_date!,
        projected: false,
      }));
    for (const o of open) {
      const p = data.plans.find((p) => p.id === o.plan_id)!;
      if (!o.due_date || p.repeat_unit === "none") continue;
      let date = nextHomeDate(p, o, o.due_date < today ? today : o.due_date);
      let n = 0;
      while (date && date <= end && n++ < 100) {
        rows.push({ plan: p, date, projected: true });
        date = nextHomeDate(p, { ...o, nominal_date: date }, date);
      }
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date));
  })();
  const scheduleGroups: {
    id: HomeScheduleFrequency;
    label: string;
    empty: string;
  }[] = [
    { id: "daily", label: "Daily", empty: "No daily work scheduled." },
    { id: "weekly", label: "Weekly", empty: "No weekly work scheduled." },
    { id: "monthly", label: "Monthly", empty: "No monthly work scheduled." },
    {
      id: "quarterly",
      label: "Quarterly",
      empty: "No quarterly work scheduled.",
    },
    { id: "yearly", label: "Yearly", empty: "No yearly work scheduled." },
    {
      id: "one-time",
      label: "One-time",
      empty: "No one-time work scheduled.",
    },
  ];
  const detailItem =
    section === "inventory" && recordId
      ? data?.items.find((i) => i.id === recordId)
      : undefined;
  const detailPlan =
    section === "maintenance" && recordId
      ? data?.plans.find((p) => p.id === recordId)
      : undefined;
  const detailOccurrence = data?.occurrences.find(
    (o) => o.plan_id === detailPlan?.id,
  );
  const matchedItems =
    data?.items.filter(
      (i) =>
        (filter === "archived" ? !!i.archived_at : !i.archived_at) &&
        ((filter !== "thing" && filter !== "supply") || i.kind === filter) &&
        (filter !== "low" || low.includes(i)) &&
        `${i.name} ${i.location} ${i.category}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) || [];
  const matchedPlans =
    data?.plans.filter(
      (p) =>
        (filter === "archived" ? !!p.archived_at : !p.archived_at) &&
        (filter !== "completed" ||
          !data.occurrences.some((o) => o.plan_id === p.id)) &&
        (filter !== "active" ||
          data.occurrences.some((o) => o.plan_id === p.id)) &&
        `${p.title} ${p.location} ${data.items.find((i) => i.id === p.item_id)?.name || ""} ${members.find((m) => m.id === p.assignee)?.name || "Anyone"}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) || [];
  const page = Math.max(0, Number(params.get("page")) || 0);
  const paging = (total: number) => (
    <div className="home-pagination">
      <span>
        {total} results · page {page + 1}
      </span>
      <button
        className="secondary"
        disabled={!page}
        onClick={() =>
          setParams((old) => {
            old.set("page", String(page - 1));
            return old;
          })
        }
      >
        Previous
      </button>
      <button
        className="secondary"
        disabled={(page + 1) * 50 >= total}
        onClick={() =>
          setParams((old) => {
            old.set("page", String(page + 1));
            return old;
          })
        }
      >
        Next
      </button>
    </div>
  );
  const history = (events = data!.events) => (
    <HomeHistory
      events={events}
      data={data!}
      members={members}
      setEditor={setEditor}
    />
  );
  return (
    <main className="home-page">
      <header className="home-header">
        <div>
          <h1>Home</h1>
        </div>
        <House className="home-hero-icon" size={44} />
      </header>
      <div className="home-scope">
        <span>Shared with your household.</span>
        <button
          className="home-text-link"
          onClick={() => setEditor({ kind: "settings" })}
          disabled={!data}
        >
          {" "}
          {data?.settings?.timezone || "Set up Home"}{" "}
        </button>
      </div>
      <nav className="home-nav" aria-label="Home sections">
        {[
          ["overview", "Overview"],
          ["maintenance", "Maintenance"],
          ["inventory", "Inventory"],
          ["schedule", "Schedule"],
        ].map(([id, label]) => (
          <NavLink
            key={id}
            className={section === id ? "active" : ""}
            to={`${basePath}/${id}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          <button className="secondary" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      )}
      {notice && (
        <p className="home-notice" role="status">
          {notice}
        </p>
      )}
      {!data ? (
        !error && <p role="status">Loading your Home workspace…</p>
      ) : !data.settings ? (
        <section className="home-panel home-empty">
          <House size={36} />
          <h2>Make room for your home.</h2>
          <p>
            Confirm a timezone and currency, then add your first item or
            maintenance task.
          </p>
          <button onClick={() => setEditor({ kind: "settings" })}>
            Set up Home
          </button>
        </section>
      ) : (
        <>
          {!recordId && (
            <div className="home-toolbar">
              {(section === "schedule" ||
                (!data.items.length && !data.plans.length)) && (
                <p className="muted">
                  {section === "schedule"
                    ? "In-app reminders · next 90 days, plus overdue work"
                    : "Add your first item or maintenance task."}
                </p>
              )}
              <button
                className="secondary"
                onClick={() => setEditor({ kind: "item" })}
              >
                <Plus size={16} /> Add item
              </button>
              <button onClick={() => setEditor({ kind: "plan" })}>
                <Plus size={16} /> Add task
              </button>
            </div>
          )}
          {recordId && (
            <Link
              className="home-text-link"
              to={
                typeof location.state?.back === "string" &&
                location.state.back.startsWith(basePath)
                  ? location.state.back
                  : `${basePath}/${section}`
              }
            >
              ← Back to list
            </Link>
          )}
          {recordId && !detailItem && !detailPlan && (
            <section className="home-panel">
              <h2>Record unavailable</h2>
              <p>
                This link may belong to another household or the record is no
                longer available.
              </p>
            </section>
          )}
          {detailItem && (
            <HomeItemDetail
              {...viewProps}
              detailItem={detailItem}
              busy={busy}
              change={change}
            />
          )}
          {detailPlan && (
            <HomePlanDetail
              {...viewProps}
              detailPlan={detailPlan}
              detailOccurrence={detailOccurrence}
              busy={busy}
              change={change}
            />
          )}
          {!recordId && section === "overview" && (
            <>
              <div className="home-summary">
                <Link to={`${basePath}/maintenance`}>
                  <Wrench />
                  <strong>
                    {
                      open.filter((o) => o.due_date && o.due_date < today)
                        .length
                    }
                  </strong>
                  <span>Overdue</span>
                </Link>
                <Link to={`${basePath}/schedule`}>
                  <CalendarDays />
                  <strong>
                    {
                      open.filter(
                        (o) =>
                          o.due_date &&
                          o.due_date >= today &&
                          o.due_date <= upcoming,
                      ).length
                    }
                  </strong>
                  <span>Due this week</span>
                </Link>
                <Link to={`${basePath}/inventory?filter=low`}>
                  <Box />
                  <strong>{low.length}</strong>
                  <span>Low-stock supplies</span>
                </Link>
              </div>
              <section className="home-panel">
                <h2>Next to care for</h2>
                {open
                  .filter((o) => o.due_date && o.due_date <= upcoming)
                  .slice(0, 10)
                  .map((o) =>
                    planRow(data.plans.find((p) => p.id === o.plan_id)!),
                  )}
                {!open.some((o) => o.due_date && o.due_date <= upcoming) && (
                  <p>Nothing due this week.</p>
                )}
                <Link className="home-text-link" to={`${basePath}/schedule`}>
                  See schedule <ArrowRight size={16} />
                </Link>
              </section>
              <section className="home-panel">
                <h2>Time to replenish</h2>
                {low.length ? (
                  low.slice(0, 10).map(stockRow)
                ) : (
                  <p>
                    No supplies are low. Add supplies to track what you have.
                  </p>
                )}
              </section>
              {history(data.events.slice(0, 8))}
            </>
          )}
          {!recordId &&
            (section === "inventory" || section === "maintenance") && (
              <>
                <div className="home-filters">
                  <label className="home-search">
                    Search {section}
                    <input
                      type="search"
                      value={search}
                      placeholder={
                        section === "inventory"
                          ? "Name, location or category"
                          : "Title, location, item or person"
                      }
                      onChange={(e) =>
                        setParams((old) => {
                          old.set("q", e.target.value);
                          old.delete("page");
                          return old;
                        })
                      }
                    />
                  </label>
                  <label>
                    Show
                    <select
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      {(section === "inventory"
                        ? [
                            ["active", "All items"],
                            ["thing", "Things"],
                            ["supply", "Supplies"],
                            ["low", "To buy"],
                            ["archived", "Archived"],
                          ]
                        : [
                            ["active", "Active"],
                            ["completed", "Completed"],
                            ["archived", "Archived"],
                          ]
                      ).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <section className="home-panel">
                  {section === "inventory"
                    ? matchedItems
                        .slice(page * 50, (page + 1) * 50)
                        .map(stockRow)
                    : matchedPlans
                        .slice(page * 50, (page + 1) * 50)
                        .map((p) => planRow(p))}
                  {!(section === "inventory"
                    ? matchedItems.length
                    : matchedPlans.length) && (
                    <div className="home-empty">
                      <Box />
                      <h2>Nothing here yet</h2>
                      <p>Add an item or task, or change your filters.</p>
                    </div>
                  )}
                </section>
                {paging(
                  section === "inventory"
                    ? matchedItems.length
                    : matchedPlans.length,
                )}
              </>
            )}
          {!recordId && section === "schedule" && (
            <>
              <header className="home-schedule-intro">
                <h2>Your agenda</h2>
                <p className="muted">
                  Work due in the next 90 days, starting with what needs
                  attention first.
                </p>
                <div
                  className="home-schedule-view"
                  role="group"
                  aria-label="Schedule view"
                >
                  <button
                    className={
                      scheduleView === "agenda" ? "active" : "secondary"
                    }
                    aria-pressed={scheduleView === "agenda"}
                    onClick={() =>
                      setParams((old) => {
                        old.delete("view");
                        return old;
                      })
                    }
                  >
                    By date
                  </button>
                  <button
                    className={
                      scheduleView === "recurrence" ? "active" : "secondary"
                    }
                    aria-pressed={scheduleView === "recurrence"}
                    onClick={() =>
                      setParams((old) => {
                        old.set("view", "recurrence");
                        return old;
                      })
                    }
                  >
                    By recurrence
                  </button>
                </div>
              </header>
              {scheduleView === "agenda" && (
                <section
                  className="home-panel home-schedule-panel"
                  aria-labelledby="home-agenda-dated"
                >
                  <h3 id="home-agenda-dated">Upcoming by date</h3>
                  {scheduleRows.length ? (
                    scheduleRows.map((row) =>
                      planRow(row.plan, row.date, row.projected),
                    )
                  ) : (
                    <p className="muted">No dated tasks in the next 90 days.</p>
                  )}
                </section>
              )}
              {scheduleView === "recurrence" &&
                scheduleGroups.map((group) => {
                  const rows = scheduleRows.filter(
                    (row) => homeScheduleFrequency(row.plan) === group.id,
                  );
                  return (
                    <section
                      className="home-panel home-schedule-panel"
                      aria-labelledby={`home-schedule-${group.id}`}
                      key={group.id}
                    >
                      <h3 id={`home-schedule-${group.id}`}>{group.label}</h3>
                      {rows.length ? (
                        rows.map((row) =>
                          planRow(row.plan, row.date, row.projected),
                        )
                      ) : (
                        <p className="muted">{group.empty}</p>
                      )}
                    </section>
                  );
                })}
              <section className="home-panel">
                <h2>Needs a date</h2>
                {open
                  .filter((o) => !o.due_date)
                  .map((o) =>
                    planRow(data.plans.find((p) => p.id === o.plan_id)!),
                  )}
                {low
                  .filter(
                    (i) =>
                      !activePlans.some(
                        (p) => p.kind === "restock" && p.item_id === i.id,
                      ),
                  )
                  .map(stockRow)}
                {!open.some((o) => !o.due_date) && !low.length && (
                  <p>Nothing waiting to be scheduled.</p>
                )}
              </section>
            </>
          )}
          {!recordId &&
            !["overview", "maintenance", "inventory", "schedule"].includes(
              section,
            ) && (
              <p>
                Page not found.{" "}
                <button onClick={() => navigate(`${basePath}/overview`)}>
                  Open overview
                </button>
              </p>
            )}
        </>
      )}
      {editor &&
        data &&
        (editor.kind === "settings" ? (
          <HomeSettingsForm
            data={data}
            save={save}
            close={() => setEditor(null)}
          />
        ) : editor.kind === "item" ? (
          <HomeItemForm
            item={editor.item}
            initialKind={editor.initialKind}
            save={save}
            close={() => setEditor(null)}
          />
        ) : editor.kind === "plan" ? (
          <HomePlanForm
            plan={editor.plan}
            item={editor.item}
            data={data}
            members={members}
            today={today}
            save={save}
            close={() => setEditor(null)}
          />
        ) : (
          <HomeActionForm
            action={editor}
            data={data}
            today={today}
            save={save}
            close={() => setEditor(null)}
          />
        ))}
    </main>
  );
}
function HomeSettingsForm({
  data,
  save,
  close,
}: {
  data: HomeData;
  save: HomeSave;
  close: () => void;
}) {
  const [timezone, setTimezone] = useState(
    data.settings?.timezone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "UTC",
  );
  const [currency, setCurrency] = useState(data.settings?.currency || "USD");
  return (
    <HomeForm
      title="Home settings"
      operation="settings"
      payload={() => ({
        timezone,
        currency,
        version: data.settings?.version || 0,
      })}
      save={save}
      close={close}
    >
      <TextField
        label="Household timezone (IANA name)"
        value={timezone}
        set={setTimezone}
        required
      />
      <p className="muted">
        For example: America/Chicago, Europe/London, or UTC. Confirm the
        timezone used by everyone in this household.
      </p>
      <label>
        Cost currency
        <input
          value={currency}
          pattern="[A-Z]{3}"
          maxLength={3}
          required
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
        />
      </label>
      <p className="muted">
        Settings apply to all members. Existing history retains its original
        dates and currency.
      </p>
    </HomeForm>
  );
}
