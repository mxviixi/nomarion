import {
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  ClipboardPlus,
  Dumbbell,
  FileCheck2,
  HeartPulse,
  House,
  Landmark,
  NotebookTabs,
  Plus,
  Sprout,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ConnectedTodayView } from "../components/ConnectedTodayView";
import { APPS } from "../lib/apps";
import { useConnectedAgenda } from "../lib/connectedAgendaReact";
import { useHouseholds } from "../lib/households";

export function Dashboard() {
  const { current, members } = useHouseholds();
  const agenda = useConnectedAgenda();
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  return (
    <main className="life-page today-page">
      <header className="page-header life-page-header">
        <div>
          <p className="eyebrow">{dateLabel.toUpperCase()}</p>
          <h1>Your life today</h1>
          <p className="lede">
            Choose a next step, capture something new or open any Life space.
          </p>
        </div>
        <div className="life-context-chip">
          <span>
            {members.length > 1 ? "Shared household" : "Household of one"}
          </span>
          <strong>{current?.name ?? "Your space"}</strong>
        </div>
      </header>
      <ConnectedTodayView agenda={agenda} />
      <p className="life-directory-link">
        Looking for a space?{" "}
        <Link to="/life">
          Open Life <ArrowRight />
        </Link>
      </p>
    </main>
  );
}

export function TodayFirstUse({ local = false }: { local?: boolean }) {
  const homePath = local ? "/local/home" : "/apps/home";
  const notesPath = local ? "/local/notes" : "/notes";
  const fitnessPath = local ? "/local/fitness" : "/apps/fitness";
  const actions = [
    {
      title: "Add a task",
      detail: "Something to do once or on a schedule",
      path: `${homePath}/schedule?add=task`,
      icon: ClipboardPlus,
      primary: true,
    },
    {
      title: "Make a note",
      detail: "A list, idea or shared checklist",
      path: `${notesPath}/new`,
      icon: StickyNote,
      primary: false,
    },
    {
      title: "Plan a workout",
      detail: "Movement for today or later",
      path: fitnessPath,
      icon: Dumbbell,
      primary: false,
    },
  ];
  return (
    <section className="today-first-use" aria-labelledby="today-first-title">
      <div className="today-first-main">
        <span className="today-first-icon">
          <Sprout aria-hidden="true" />
        </span>
        <h2 id="today-first-title">Start with one thing</h2>
        <p>
          Add something useful now. Nomarion will bring it back here when it
          needs your attention.
        </p>
        <div className="today-first-actions">
          {actions.map(({ title, detail, path, icon: Icon, primary }) => (
            <Link className={primary ? "primary" : ""} to={path} key={title}>
              <Icon aria-hidden="true" />
              <span>
                <strong>{title}</strong>
                <small>{detail}</small>
              </span>
              <ArrowRight aria-hidden="true" />
            </Link>
          ))}
        </div>
      </div>
      <aside className="today-first-expectation">
        <p className="eyebrow">WHAT WILL SHOW UP HERE</p>
        <ul>
          <li>
            <CalendarClock aria-hidden="true" /> Tasks when they become due
          </li>
          <li>
            <Dumbbell aria-hidden="true" /> Workouts you plan
          </li>
          <li>
            <HeartPulse aria-hidden="true" /> Upcoming appointments
          </li>
        </ul>
      </aside>
    </section>
  );
}

export function TodayPanel({ full = false }: { full?: boolean }) {
  const month = new Intl.DateTimeFormat(undefined, { month: "long" }).format(
    new Date(),
  );
  const actions: TodayAction[] = [
    {
      title: "Review upcoming home work",
      detail: "Open the schedule and handle what is due next.",
      meta: "Home · Household",
      action: "Review",
      path: "/apps/home/schedule",
      icon: House,
      tone: "home",
    },
    {
      title: "Continue your fitness plan",
      detail: "Start a planned workout or log movement.",
      meta: "Fitness · Personal",
      action: "Open plan",
      path: "/apps/fitness",
      icon: Dumbbell,
      tone: "fitness",
    },
    {
      title: "Check appointments and records",
      detail: "Review your private health workspace.",
      meta: "Health · Private",
      action: "Review",
      path: "/apps/health/appointments",
      icon: HeartPulse,
      tone: "health",
    },
    {
      title: `Review the ${month} plan`,
      detail: "Revisit household assumptions and saved scenarios.",
      meta: "Finance · Household",
      action: "Open plan",
      path: "/apps/finance",
      icon: Landmark,
      tone: "finance",
    },
    {
      title: "Pick up a shared list",
      detail: "Open pinned notes and finish the next item.",
      meta: "Notes · Household",
      action: "Open notes",
      path: "/notes",
      icon: NotebookTabs,
      tone: "notes",
    },
  ];
  const visibleActions = full ? actions : actions.slice(0, 3);
  return (
    <section
      className={`life-today-panel ${full ? "full" : ""}`}
      aria-labelledby={full ? "today-main-title" : "today-rail-title"}
    >
      <div className="life-section-heading">
        <div>
          <CalendarCheck2 />
          <div>
            <p className="eyebrow">TODAY</p>
            <h2 id={full ? "today-main-title" : "today-rail-title"}>
              Move life forward
            </h2>
          </div>
        </div>
        {!full && <Link to="/">Open Today</Link>}
      </div>
      <div className="life-today-actions">
        {visibleActions.map((item) => (
          <TodayActionCard key={item.title} item={item} compact={!full} />
        ))}
      </div>
      {full && (
        <div className="life-today-secondary">
          <FileCheck2 aria-hidden="true" />
          <span>
            <strong>Today is your working view.</strong>
            <small>
              Nomarion will bring confirmed due items here as each space adds
              Today support.
            </small>
          </span>
        </div>
      )}
      <div className="life-quick-actions">
        <Link to="/notes/new">
          <Plus /> New note
        </Link>
        <Link to="/apps/home/schedule?add=task">
          <Plus /> Home task
        </Link>
        <Link to="/apps/fitness">
          <Plus /> Log movement
        </Link>
      </div>
    </section>
  );
}

type TodayAction = {
  title: string;
  detail: string;
  meta: string;
  action: string;
  path: string;
  icon: LucideIcon;
  tone: "home" | "fitness" | "health" | "finance" | "notes";
};

function TodayActionCard({
  item,
  compact,
}: {
  item: TodayAction;
  compact: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      to={item.path}
      className={`life-today-action ${item.tone} ${compact ? "compact" : ""}`}
    >
      <span className="life-today-action-icon">
        <Icon aria-hidden="true" />
      </span>
      <span className="life-today-action-copy">
        <strong>{item.title}</strong>
        {!compact && <span>{item.detail}</span>}
        <small>{item.meta}</small>
      </span>
      <span className="life-today-action-cta">
        {item.action} <ArrowRight aria-hidden="true" />
      </span>
    </Link>
  );
}

export function AppPage() {
  const { appId } = useParams();
  const app = APPS.find((item) => item.id === appId);
  if (!app)
    return (
      <main>
        <h1>App not found</h1>
      </main>
    );
  const Icon = app.icon;
  return (
    <main>
      <Link to="/life" className="back">
        ← Life
      </Link>
      <section className={`module-hero ${app.accent}`}>
        <span className="icon-wrap">
          <Icon />
        </span>
        <p className="eyebrow">{app.eyebrow}</p>
        <h1>{app.name}</h1>
        <p>{app.description}</p>
      </section>
      <section className="coming-soon">
        <h2>Coming soon</h2>
        <p>This space isn’t available yet.</p>
      </section>
    </main>
  );
}
