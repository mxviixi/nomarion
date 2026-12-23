import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  Dumbbell,
  House,
  Laptop,
  Music2,
  PiggyBank,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBasket,
  Wallet,
  Zap,
} from "lucide-react";
import {
  firstDay,
  frequencies,
  intervalLabel,
  lastDay,
  monthSchedule,
  monthStart,
  nextDate,
  shift,
  type Transaction,
} from "../lib/recurringFinance";
import { RecurringTransactionEditor } from "./RecurringTransactionEditor";
import {
  ScheduleConflict,
  type ScheduleSnapshot,
  type ScheduleMember,
} from "../lib/recurringFinanceStore";
import "./recurring-finance.css";

const icons = {
  Housing: House,
  Paycheck: BriefcaseBusiness,
  Subscriptions: Music2,
  Utilities: Zap,
  Insurance: ShieldCheck,
  Transport: Car,
  Health: Dumbbell,
  Food: ShoppingBasket,
  Savings: PiggyBank,
  Debt: CreditCard,
  Freelance: Laptop,
  Other: CircleDollarSign,
};
const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
function money(cents: number) {
  return currency.format(cents / 100);
}
function dateLabel(date: string, format: Intl.DateTimeFormatOptions) {
  return new Date(date).toLocaleDateString("en-US", {
    ...format,
    timeZone: "UTC",
  });
}
export function localToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
}
function useToday() {
  const [today, setToday] = useState(localToday);
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      setToday(localToday());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(
        refresh,
        Math.max(1, midnight.getTime() - Date.now()),
      );
    }
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
function SignedAmount({ item }: { item: Transaction }) {
  return (
    <strong className="rec-amount" data-kind={item.kind}>
      {item.kind === "Income" ? "+" : "−"}
      {money(item.cents)}
    </strong>
  );
}
type Schedule = ReturnType<typeof monthSchedule>;
function MonthlySummary({
  totals,
  first,
}: {
  totals: Schedule["totals"];
  first: string;
}) {
  const month = dateLabel(first, { month: "long" });
  const net = totals.Income.cents - totals.Expense.cents;
  return (
    <section
      className="rec-summary"
      data-wide={
        Math.max(totals.Income.cents, totals.Expense.cents) >= 100_000_000
      }
      aria-label="Scheduled monthly totals"
      aria-live="polite"
    >
      {(["Income", "Expense"] as const).map((kind) => {
        const income = kind === "Income";
        const Icon = income ? ArrowDownLeft : ArrowUpRight;
        const { count, cents } = totals[kind];
        return (
          <article key={kind} data-kind={kind}>
            <div>
              <span className="rec-badge">
                <Icon size={19} />
              </span>
              {month} {income ? "income" : "expenses"}
            </div>
            <strong>{money(cents)}</strong>
            <small>
              {count} scheduled {count === 1 ? "payment" : "payments"}
            </small>
          </article>
        );
      })}
      <article className="rec-net">
        <svg
          aria-hidden="true"
          viewBox="0 0 360 150"
          preserveAspectRatio="none"
        >
          {Array.from({ length: 25 }, (_, i) => (
            <path
              key={i}
              d={`M 40 ${160 + i * 3} C 185 ${185 - i * 4} 234 ${15 + i * 7} 390 ${30 + i * 4}`}
            />
          ))}
        </svg>
        <div>
          <span className="rec-badge">
            <Wallet size={18} />
          </span>
          Net cash flow
        </div>
        <strong>
          {net > 0 ? "+" : ""}
          {money(net)}
        </strong>
        <small>{dateLabel(first, { month: "long", year: "numeric" })}</small>
      </article>
    </section>
  );
}

type OwnerLabel = (item: Transaction) => string;
type CalendarProps = {
  ownerLabel: OwnerLabel;
  today: string;
  selected: string;
  days: Schedule["days"];
  select: (date: string) => void;
  edit: (item: Transaction) => void;
  add: (date: string) => void;
};
function ScheduleCalendar({
  ownerLabel,
  today,
  selected,
  days,
  select,
  edit,
  add,
}: CalendarProps) {
  const [open, setOpen] = useState(false);
  const activeDay = useRef<HTMLButtonElement>(null);
  const daySteps: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
  };
  const first = monthStart(selected);
  const month = dateLabel(first, { month: "long", year: "numeric" });
  const offset = new Date(first).getUTCDay();
  const count = new Date(
    shift(shift(first, "months", 1), "days", -1),
  ).getUTCDate();
  const entries = days.get(selected) ?? [];
  return (
    <aside className="rec-calendar" aria-label="Payment calendar">
      <button
        className="rec-expand"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <CalendarDays size={18} />
        {month}
        <ChevronDown size={18} />
      </button>
      <div className={open ? "rec-dates expanded" : "rec-dates"}>
        <header>
          <h2>{month}</h2>
          <button
            className="rec-icon"
            aria-label="Previous month"
            disabled={first === firstDay}
            onClick={() => select(shift(first, "months", -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="rec-icon"
            aria-label="Next month"
            disabled={first === monthStart(lastDay)}
            onClick={() => select(shift(first, "months", 1))}
          >
            <ChevronRight size={18} />
          </button>
        </header>
        <div className="rec-grid">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
            <span key={day}>{day}</span>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const date = shift(first, "days", i);
            const scheduled = days.get(date) ?? [];
            return (
              <button
                key={i}
                ref={date === selected ? activeDay : undefined}
                tabIndex={date === selected ? 0 : -1}
                onKeyDown={(event) => {
                  const step = daySteps[event.key];
                  if (!step) return;
                  event.preventDefault();
                  const next = shift(date, "days", step);
                  if (next < firstDay || next > lastDay) return;
                  select(next);
                  requestAnimationFrame(() => activeDay.current?.focus());
                }}
                aria-pressed={date === selected}
                aria-current={today === date ? "date" : undefined}
                style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                aria-label={`${dateLabel(date, { month: "long", day: "numeric", year: "numeric" })}, ${scheduled.length} scheduled`}
                onClick={() => select(date)}
              >
                {i + 1}
                <span>
                  {(["Income", "Expense"] as const).map(
                    (kind) =>
                      scheduled.some((t) => t.kind === kind) && (
                        <i key={kind} data-kind={kind} />
                      ),
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="rec-legend">
          <i data-kind="Income" />
          Income
          <i data-kind="Expense" />
          Expense
          {today !== selected && (
            <button
              onClick={() => {
                select(today);
                requestAnimationFrame(() => activeDay.current?.focus());
              }}
            >
              Today
            </button>
          )}
        </div>
        <section aria-live="polite">
          <header>
            <h3>
              {selected === today
                ? "Today"
                : dateLabel(selected, { weekday: "long" })}
              , {dateLabel(selected, { month: "short", day: "numeric" })}
            </h3>
            <button
              className="rec-icon"
              onClick={() => add(selected)}
              aria-label="Add on selected date"
            >
              <Plus size={18} />
            </button>
          </header>
          {entries.length === 0 && <small>No transactions scheduled.</small>}
          {entries.map((item) => (
            <button
              className="rec-event"
              key={item.id}
              onClick={() => edit(item)}
            >
              <i data-kind={item.kind} />
              <span>
                {item.name}
                {ownerLabel(item) && (
                  <small className="rec-owner">{ownerLabel(item)}</small>
                )}
              </span>
              <SignedAmount item={item} />
            </button>
          ))}
        </section>
      </div>
    </aside>
  );
}

const filters = ["All", "Income", "Expenses", "Paused"] as const;
type Filter = (typeof filters)[number];
function nextLabel(date: string | null, today: string) {
  if (!date) return "Ended";
  if (date === today) return "Today";
  if (date === shift(today, "days", 1)) return "Tomorrow";
  return dateLabel(date, {
    month: "short",
    day: "numeric",
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  });
}
type ListView = { filter: Filter; query: string };
const allTransactions: ListView = { filter: "All", query: "" };
function TransactionList({
  ownerLabel,
  viewerId,
  view,
  changeView,
  items,
  today,
  edit,
}: {
  ownerLabel: OwnerLabel;
  viewerId?: string;
  view: ListView;
  changeView: (view: ListView) => void;
  items: Transaction[];
  today: string;
  edit: (item: Transaction) => void;
}) {
  const { filter, query } = view;
  const rows = items
    .filter((item) => {
      const matches =
        filter === "All" ||
        (item.paused
          ? filter === "Paused"
          : filter === (item.kind === "Expense" ? "Expenses" : "Income"));
      return (
        matches &&
        [
          item.name,
          item.category,
          intervalLabel(item.interval),
          ownerLabel(item),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .map((item) => ({ item, date: nextDate(item, today) }))
    .sort(
      (a, b) =>
        Number(a.item.paused) - Number(b.item.paused) ||
        Number(!a.date) - Number(!b.date) ||
        (a.date ?? "").localeCompare(b.date ?? ""),
    );
  return (
    <section className="rec-list" aria-label="Recurring schedules">
      <header>
        <div className="rec-tabs" role="group" aria-label="Filter transactions">
          {filters.map((value) => (
            <button
              key={value}
              aria-pressed={value === filter}
              onClick={() => changeView({ filter: value, query })}
            >
              {value}
              {value === "All" && <span>{items.length}</span>}
            </button>
          ))}
        </div>
        <label>
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) =>
              changeView({ filter, query: event.target.value })
            }
            placeholder="Search"
            aria-label="Search transactions"
          />
        </label>
      </header>
      <div className="rec-row rec-head" aria-hidden="true">
        <span>Transaction</span>
        <span>Frequency</span>
        <span>
          Next date <ArrowDown size={13} />
        </span>
        <span>Amount</span>
      </div>
      {rows.map(({ item, date }) => {
        const Icon = icons[item.category];
        const owner = ownerLabel(item);
        const readOnly = viewerId && item.ownerId !== viewerId;
        return (
          <button
            key={item.id}
            className="rec-row"
            onClick={() => edit(item)}
            aria-label={`${readOnly ? "View" : "Edit"} ${item.name}${owner ? ", " + owner : ""}, ${item.category}, ${item.kind}, ${money(item.cents)}, ${intervalLabel(item.interval)}, ${item.paused ? "Paused" : nextLabel(date, today)}`}
          >
            <span className="rec-name">
              <span className="rec-badge" data-category={item.category}>
                <Icon size={19} />
              </span>
              <span>
                {item.name}
                <small className={owner ? "rec-owner" : undefined}>
                  <span>
                    {item.category}
                    {owner ? " · " : ""}
                  </span>
                  {owner}
                </small>
              </span>
            </span>
            <span className="rec-frequency">
              {intervalLabel(item.interval)}
            </span>
            <span className="rec-next">
              {item.paused ? "Paused" : nextLabel(date, today)}
            </span>
            <SignedAmount item={item} />
            <ChevronRight size={16} />
          </button>
        );
      })}
      {!rows.length && (
        <div className="rec-empty">
          <p role="status">
            {items.length
              ? "No transactions match this view."
              : "Add a transaction to start your schedule."}
          </p>
          {items.length > 0 && (
            <button
              className="secondary"
              onClick={() => changeView(allTransactions)}
            >
              Show all transactions
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ProfileComparison({
  members,
  totals,
}: {
  members: ScheduleMember[];
  totals: Schedule["totals"];
}) {
  const saved = members.filter((member) => member.income !== null);
  const plan = (field: "income" | "spending") =>
    currency.format(saved.reduce((sum, m) => sum + (m[field] ?? 0), 0));
  return (
    <details className="rec-compare">
      <summary>Compare with saved profiles</summary>
      <p>
        Scheduled amounts are shown separately. They never change your profile,
        household totals or retirement plan.
      </p>
      {saved.length !== members.length && (
        <p>
          {saved.length} of {members.length} profiles saved. The comparison is
          incomplete.
        </p>
      )}
      {saved.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Monthly</th>
              <th scope="col">Scheduled</th>
              <th scope="col">Saved plan</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Income</th>
              <td>{money(totals.Income.cents)}</td>
              <td>{plan("income")}</td>
            </tr>
            <tr>
              <th scope="row">Expenses</th>
              <td>{money(totals.Expense.cents)}</td>
              <td>{plan("spending")}</td>
            </tr>
          </tbody>
        </table>
      )}
    </details>
  );
}

type WorkspaceProps = {
  items: Transaction[];
  connection?: { data: ScheduleSnapshot; refresh: () => Promise<void> };
  commit: (item: Transaction, remove: boolean) => Promise<void> | void;
};
export function RecurringFinanceWorkspace({
  items: allItems,
  connection,
  commit,
}: WorkspaceProps) {
  const today = useToday();
  const [mine, setMine] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"conflict" | "failed" | null>(null);
  const newId = useRef("");
  const viewerId = connection?.data.viewerId;
  const items = useMemo(
    () =>
      mine ? allItems.filter((entry) => entry.ownerId === viewerId) : allItems,
    [allItems, mine, viewerId],
  );
  const members = connection?.data.members ?? [];
  function ownerLabel(item: Transaction) {
    if (!connection) return "";
    if (item.ownerId === viewerId) return "You";
    return (
      members.find((member) => member.id === item.ownerId)?.name ||
      "Household member"
    );
  }
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? today;
  function select(date: string) {
    setPicked(date === today ? null : date);
  }
  const [view, changeView] = useState(allTransactions);
  const [draft, edit] = useState<Transaction | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const first = monthStart(selected);
  const schedule = useMemo(() => monthSchedule(items, first), [items, first]);
  function add(start: string) {
    newId.current = crypto.randomUUID();
    edit({
      id: "",
      name: "",
      kind: "Expense",
      category: "Other",
      interval: frequencies.Monthly,
      cents: 0,
      start,
      paused: false,
    });
  }
  function save(item: Transaction, remove = false) {
    if (pending) return;
    setFailure(null);
    const request = commit(
      item.id ? item : { ...item, id: newId.current },
      remove,
    );
    if (request) {
      setPending(true);
      void request.then(
        () => {
          setPending(false);
          if (remove) close();
          else saved(item);
        },
        (reason) => {
          setPending(false);
          setFailure(
            reason instanceof ScheduleConflict ? "conflict" : "failed",
          );
        },
      );
    } else if (remove) close();
    else saved(item);
  }
  function saved(item: Transaction) {
    if (!item.id) changeView(allTransactions);
    if (!item.paused) {
      const onSelectedDay = item.id
        ? schedule.days.get(selected)?.some((entry) => entry.id === item.id)
        : selected === item.start;
      const next = nextDate(item, onSelectedDay ? selected : today);
      select(!next || next > lastDay ? item.start : next);
    }
    close();
  }
  function close() {
    setFailure(null);
    edit(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) addButton.current?.focus();
    });
  }
  return (
    <div
      className={
        connection ? "finance recurring rec-connected" : "finance recurring"
      }
    >
      <main>
        <header className="rec-title">
          <div>
            <h2>Recurring transactions</h2>
            <p>
              {connection
                ? "Shared with your household. Only the owner can edit each schedule."
                : "Sample data · Changes reset when you leave or reload."}
            </p>
          </div>
          <button
            className="primary"
            ref={addButton}
            onClick={() => add(today)}
          >
            <Plus size={19} />
            Add transaction
          </button>
        </header>
        {connection && (
          <div className="rec-tools">
            <div
              className="rec-switch"
              role="group"
              aria-label="Schedule scope"
            >
              <button aria-pressed={!mine} onClick={() => setMine(false)}>
                Household
              </button>
              <button aria-pressed={mine} onClick={() => setMine(true)}>
                Mine
              </button>
            </div>
            <button
              className="secondary"
              onClick={() => void connection.refresh()}
            >
              Refresh
            </button>
          </div>
        )}
        <MonthlySummary totals={schedule.totals} first={first} />
        {connection && (
          <ProfileComparison
            totals={schedule.totals}
            members={members.filter((m) => !mine || m.id === viewerId)}
          />
        )}
        <div className="rec-layout">
          <ScheduleCalendar
            ownerLabel={ownerLabel}
            today={today}
            selected={selected}
            days={schedule.days}
            select={select}
            edit={edit}
            add={add}
          />
          <TransactionList
            ownerLabel={ownerLabel}
            viewerId={viewerId}
            view={view}
            changeView={changeView}
            today={today}
            items={items}
            edit={edit}
          />
        </div>
      </main>
      {draft && (
        <RecurringTransactionEditor
          item={draft}
          onClose={close}
          onSave={save}
          connected={!!connection}
          readOnlyOwner={
            connection && draft.id && draft.ownerId !== viewerId
              ? ownerLabel(draft)
              : undefined
          }
          pending={pending}
          failure={failure}
          onReload={() => {
            close();
            void connection?.refresh();
          }}
          onRemove={() => save(draft, true)}
        />
      )}
    </div>
  );
}
