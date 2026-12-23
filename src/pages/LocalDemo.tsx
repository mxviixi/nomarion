import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  CirclePlus,
  ClipboardPlus,
  Dumbbell,
  Grid2X2,
  HeartPulse,
  House,
  Landmark,
  LockKeyhole,
  NotebookTabs,
  PackagePlus,
  Plane,
  Sparkles,
  StickyNote,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useLocalDemo } from "../lib/localDemo";
import { preloadNotes, preloadTravel } from "../lib/routePreload";
import type { CaptureDestination } from "../lib/capture";
import "./LocalDemo.css";

const demoTabs = [
  { to: "/", label: "Today", icon: CalendarCheck2, end: true },
  { to: "/local/life", label: "Life", icon: Grid2X2, end: false },
  { to: "/local/add", label: "Add", icon: CirclePlus, end: false },
  { to: "/local/ai", label: "Ask Luna", icon: Sparkles, end: false },
  { to: "/local/settings", label: "You", icon: UserRound, end: false },
] as const;

const connectedTabs = [
  { to: "/", label: "Today", icon: CalendarCheck2, end: true },
  { to: "/life", label: "Life", icon: Grid2X2, end: false },
  { to: "/add", label: "Add", icon: CirclePlus, end: false },
  { to: "/ai", label: "Ask Luna", icon: Sparkles, end: false },
  { to: "/you", label: "You", icon: UserRound, end: false },
] as const;

const lifePaths = [
  "/local/life",
  "/local/fitness",
  "/local/health",
  "/local/finance",
  "/local/travel",
  "/local/home",
  "/local/notes",
];

export function LocalDemoFrame({ children }: { children: ReactNode }) {
  const { lowStimulation } = useLocalDemo();
  return (
    <MobileAppFrame variant="demo" lowStimulation={lowStimulation}>
      {children}
    </MobileAppFrame>
  );
}

export function ConnectedMobileFrame({ children }: { children: ReactNode }) {
  return <MobileAppFrame variant="connected">{children}</MobileAppFrame>;
}

function MobileAppFrame({
  children,
  variant,
  lowStimulation = false,
}: {
  children: ReactNode;
  variant: "demo" | "connected";
  lowStimulation?: boolean;
}) {
  const location = useLocation();
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const isChat =
    location.pathname === (variant === "demo" ? "/local/ai" : "/ai");
  useEffect(() => {
    document.documentElement.classList.add("local-demo-root");
    document.body.classList.add("local-demo-root");
    return () => {
      document.documentElement.classList.remove("local-demo-root");
      document.body.classList.remove("local-demo-root");
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const stableViewport = {
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const updateViewport = () => {
      // Ignore iOS rubber-band viewport motion. Only follow a material height
      // reduction from the software keyboard; reset the baseline on rotation.
      if (viewport && viewport.scale !== 1) return;
      const height = viewport?.height ?? window.innerHeight;
      if (Math.abs(window.innerWidth - stableViewport.width) > 1) {
        stableViewport.width = window.innerWidth;
        stableViewport.height = window.innerHeight;
      }
      const keyboardOpen = stableViewport.height - height >= 96;
      shell.current?.style.setProperty(
        "--demo-viewport-height",
        `${keyboardOpen ? height : stableViewport.height}px`,
      );
      shell.current?.style.setProperty(
        "--demo-viewport-top",
        `${keyboardOpen ? Math.max(0, viewport?.offsetTop ?? 0) : 0}px`,
      );
    };
    updateViewport();
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
    };
  }, []);
  const scrollPositions = useRef(new Map<string, number>());
  const connectedLifePaths = ["/life", "/apps/", "/notes"];
  const connectedYouPaths = ["/you", "/account", "/household"];
  const section =
    location.pathname === "/"
      ? "today"
      : variant === "connected" &&
          connectedYouPaths.some((path) => location.pathname.startsWith(path))
        ? "you"
        : variant === "connected" && location.pathname.startsWith("/add")
          ? "add"
          : variant === "connected" &&
              connectedLifePaths.some((path) =>
                location.pathname.startsWith(path),
              )
            ? location.pathname.split("/").slice(0, 3).join("/")
            : location.pathname.startsWith("/local/settings")
              ? location.pathname
              : location.pathname.startsWith("/local/add")
                ? "add"
                : lifePaths.some((path) => location.pathname.startsWith(path))
                  ? location.pathname.split("/").slice(0, 3).join("/")
                  : "life";

  useEffect(() => {
    const restoredPosition = scrollPositions.current.get(section) ?? 0;
    if (content.current) content.current.scrollTop = restoredPosition;
    const focusAtNavigation = document.activeElement;
    const focusHeading = () => {
      const heading = Array.from(
        content.current?.querySelectorAll<HTMLElement>("h1") ?? [],
      ).find(
        (candidate) =>
          !candidate.hidden && candidate.getAttribute("aria-hidden") !== "true",
      );
      if (!heading) return false;
      if (
        document.activeElement !== document.body &&
        document.activeElement !== focusAtNavigation
      )
        return true;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return true;
    };
    const observer = focusHeading()
      ? null
      : new MutationObserver(() => {
          if (focusHeading()) observer?.disconnect();
        });
    if (content.current)
      observer?.observe(content.current, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      scrollPositions.current.set(section, content.current?.scrollTop ?? 0);
    };
  }, [section]);

  const tabs = variant === "demo" ? demoTabs : connectedTabs;
  const activeLifePaths = variant === "demo" ? lifePaths : connectedLifePaths;
  return (
    <div
      ref={shell}
      className={`local-demo-shell${isChat ? " is-chat" : ""}${lowStimulation ? " is-low-stimulation" : ""}`}
    >
      <div
        ref={content}
        className="local-demo-content"
        role="region"
        aria-label="Page content"
      >
        {children}
      </div>
      <nav className="local-demo-tabs" aria-label="Main navigation">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => {
              const lifeIsActive =
                label === "Life" &&
                activeLifePaths.some((path) =>
                  location.pathname.startsWith(path),
                );
              const youIsActive =
                variant === "connected" &&
                label === "You" &&
                connectedYouPaths.some((path) =>
                  location.pathname.startsWith(path),
                );
              return isActive || lifeIsActive || youIsActive
                ? "active"
                : undefined;
            }}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

type LifeSpaceProps = {
  title: string;
  description: string;
  scope: string;
  to?: string;
  icon: LucideIcon;
  tone: "fitness" | "health" | "finance" | "travel" | "home" | "notes";
  personal?: boolean;
  comingSoon?: boolean;
};

function LifeSpace({
  title,
  description,
  scope,
  to,
  icon: Icon,
  tone,
  personal = false,
  comingSoon = false,
}: LifeSpaceProps) {
  const content = (
    <>
      <span className={`local-life-space-icon ${tone}`}>
        <Icon aria-hidden="true" />
      </span>
      <span className="local-life-space-copy">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <span className="local-life-space-scope">
        {personal ? (
          <LockKeyhole aria-hidden="true" />
        ) : (
          <UsersRound aria-hidden="true" />
        )}
        {scope}
      </span>
      {comingSoon ? (
        <span className="local-life-coming-soon">Coming soon</span>
      ) : (
        <ChevronRight className="local-life-chevron" aria-hidden="true" />
      )}
    </>
  );

  return to ? (
    <Link
      className="local-life-space"
      to={to}
      onPointerEnter={
        tone === "notes"
          ? preloadNotes
          : tone === "travel"
            ? preloadTravel
            : undefined
      }
      onFocus={
        tone === "notes"
          ? preloadNotes
          : tone === "travel"
            ? preloadTravel
            : undefined
      }
    >
      {content}
    </Link>
  ) : (
    <div className="local-life-space is-muted">{content}</div>
  );
}

export function LocalLife() {
  const { householdMode, setHouseholdMode, dueTasks, pinnedNotes } =
    useLocalDemo();
  const shared = householdMode === "shared";

  return (
    <main className="local-demo-page local-life">
      <header className="local-demo-section-heading">
        <p className="eyebrow">ALL YOUR SPACES</p>
        <h1>Life</h1>
        <p>
          {shared
            ? "Your private spaces and the plans you share with Sam."
            : "Everything you manage for yourself, with room to share later."}
        </p>
      </header>

      <div
        className="local-household-switch"
        role="group"
        aria-label="Household example"
      >
        <button
          type="button"
          aria-pressed={!shared}
          onClick={() => setHouseholdMode("solo")}
        >
          Household of 1
        </button>
        <button
          type="button"
          aria-pressed={shared}
          onClick={() => setHouseholdMode("shared")}
        >
          Shared household
        </button>
      </div>

      <section className="local-life-section" aria-labelledby="personal-spaces">
        <div className="local-life-section-heading">
          <h2 id="personal-spaces">Personal</h2>
          <span>Just for you</span>
        </div>
        <div className="local-life-grid">
          <LifeSpace
            title="Fitness"
            description="Today, plans and progress"
            scope="Private"
            to="/local/fitness"
            icon={Dumbbell}
            tone="fitness"
            personal
          />
          <LifeSpace
            title="Health"
            description="Records and appointments"
            scope="Shared by permission"
            to="/local/health"
            icon={HeartPulse}
            tone="health"
            personal
          />
        </div>
      </section>

      <section className="local-life-section" aria-labelledby="shared-spaces">
        <div className="local-life-section-heading">
          <h2 id="shared-spaces">Plans &amp; home</h2>
          <span>{shared ? "With Sam" : "Only you"}</span>
        </div>
        <div className="local-life-grid">
          <LifeSpace
            title="Finance"
            description="Budgets, bills and goals"
            scope={shared ? "Shared household" : "Private to you"}
            to="/local/finance"
            icon={Landmark}
            tone="finance"
          />
          <LifeSpace
            title="Travel"
            description="Trips and itineraries"
            scope={shared ? "Shared with Sam" : "Private to you"}
            icon={Plane}
            tone="travel"
            to="/local/travel"
          />
          <LifeSpace
            title="Home"
            description="Tasks, supplies and schedule"
            scope={`${dueTasks.length} due · ${shared ? "Shared" : "Only you"}`}
            to="/local/home"
            icon={House}
            tone="home"
          />
          <LifeSpace
            title="Notes"
            description="Lists and useful details"
            scope={`${pinnedNotes.length} pinned · ${shared ? "Shared" : "Only you"}`}
            to="/local/notes"
            icon={NotebookTabs}
            tone="notes"
          />
        </div>
      </section>

      {!shared && (
        <section className="local-life-invite" aria-label="Household sharing">
          <UsersRound aria-hidden="true" />
          <div>
            <strong>Invite someone when you’re ready</strong>
            <p>Your spaces stay intact when your household grows.</p>
          </div>
        </section>
      )}

      <Link className="local-life-luna" to="/local/ai">
        <Sparkles aria-hidden="true" />
        <span>
          <strong>Ask Luna</strong>
          <small>Think across your enabled spaces</small>
        </span>
        <ChevronRight aria-hidden="true" />
      </Link>
    </main>
  );
}

function addActions(local: boolean) {
  return [
    {
      title: "Workout",
      description: "Start or log movement",
      to: local ? "/local/fitness" : "/apps/fitness",
      icon: Dumbbell,
      tone: "fitness",
    },
    {
      title: "Home task",
      description: "Add work and a due date",
      to: local
        ? "/local/home/schedule?add=task"
        : "/apps/home/schedule?add=task",
      icon: ClipboardPlus,
      tone: "home",
    },
    {
      title: "Supply",
      description: "Track something you keep on hand",
      to: local
        ? "/local/home/inventory?add=supply"
        : "/apps/home/inventory?add=supply",
      icon: PackagePlus,
      tone: "home",
    },
    {
      title: "Note",
      description: "Capture a thought or list",
      to: local ? "/local/notes/new" : "/notes/new",
      icon: StickyNote,
      tone: "notes",
    },
  ] as const;
}

export function LocalAdd() {
  const { capture, householdName, timezone } = useLocalDemo();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [destination, setDestination] = useState<CaptureDestination>("inbox");
  const [repeatDaily, setRepeatDaily] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const sharedHome = destination === "home-task";

  function edit(change: () => void) {
    if (failed) {
      requestId.current = crypto.randomUUID();
      setFailed(false);
    }
    setNotice("");
    setError("");
    change();
  }

  function clear() {
    requestId.current = crypto.randomUUID();
    setTitle("");
    setDueDate("");
    setDestination("inbox");
    setRepeatDaily(false);
    setNotice("");
    setError("");
    setFailed(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await capture({
        requestId: requestId.current,
        title: trimmed,
        details: "",
        destination,
        visibility: sharedHome ? "household" : "personal",
        date: dueDate || null,
        time: null,
        timezone,
        estimatedMinutes: null,
        assigneeId: null,
        destinationConfirmed: sharedHome,
        visibilityConfirmed: sharedHome,
        repeat: sharedHome ? (repeatDaily ? "daily" : "none") : undefined,
      });
      setNotice(
        sharedHome
          ? `Saved as a task shared with ${householdName}.`
          : dueDate
            ? "Saved to your private Inbox with a date."
            : "Saved to your private Inbox. Add a date when you are ready.",
      );
      requestId.current = crypto.randomUUID();
      setTitle("");
      setDueDate("");
      setDestination("inbox");
      setRepeatDaily(false);
      setFailed(false);
    } catch (reason) {
      setFailed(true);
      setError(
        reason instanceof Error
          ? reason.message
          : "This task could not be saved. Your input is still here.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="local-demo-page local-add">
      <header className="local-demo-section-heading">
        <p className="eyebrow">QUICK CAPTURE</p>
        <h1>Add</h1>
        <p>Get it out of your head. Only the title is required.</p>
      </header>

      <form className="local-capture" onSubmit={(event) => void save(event)}>
        <label>
          What do you want to remember?
          <input
            autoComplete="off"
            autoFocus
            value={title}
            onChange={(event) => edit(() => setTitle(event.target.value))}
            placeholder="Call the dentist"
            required
          />
        </label>
        <label>
          When? <span>Optional</span>
          <input
            type="date"
            value={dueDate}
            required={sharedHome && repeatDaily}
            onChange={(event) => edit(() => setDueDate(event.target.value))}
          />
        </label>
        <fieldset>
          <legend>Save destination</legend>
          <label>
            <input
              type="radio"
              name="capture-destination"
              checked={destination === "inbox"}
              onChange={() => edit(() => setDestination("inbox"))}
            />
            Personal Inbox · Only you
          </label>
          <label>
            <input
              type="radio"
              name="capture-destination"
              checked={sharedHome}
              onChange={() => edit(() => setDestination("home-task"))}
            />
            Shared Home task
          </label>
        </fieldset>
        {sharedHome ? (
          <label className="local-capture-repeat">
            <input
              type="checkbox"
              checked={repeatDaily}
              onChange={(event) =>
                edit(() => setRepeatDaily(event.target.checked))
              }
            />
            Repeat daily after completion
          </label>
        ) : null}
        <div className="local-capture-review" aria-label="Destination review">
          <CheckCircle2 aria-hidden="true" />
          <span>
            <strong>
              {sharedHome
                ? `Home task · Shared with ${householdName}`
                : "Personal Inbox · Only you"}
            </strong>
            <small>
              {sharedHome
                ? "Everyone in this household can see this task."
                : dueDate
                  ? "This stays private and keeps the selected date."
                  : "This stays private until you choose what to do with it."}
            </small>
          </span>
        </div>
        <div className="local-capture-actions">
          <button type="submit" disabled={busy || !title.trim()}>
            {busy
              ? "Saving…"
              : sharedHome
                ? "Save shared Home task"
                : "Save to personal Inbox"}
          </button>
          {(title || dueDate || sharedHome || repeatDaily) && (
            <button type="button" className="secondary" onClick={clear}>
              Clear
            </button>
          )}
        </div>
        {notice ? <p role="status">{notice}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </form>

      <QuickAdd local compact />
    </main>
  );
}

export function QuickAdd({
  local = false,
  compact = false,
}: {
  local?: boolean;
  compact?: boolean;
}) {
  const Wrapper = compact ? "section" : "main";
  return (
    <Wrapper
      className={compact ? "local-add-more" : "local-demo-page local-add"}
      aria-labelledby={compact ? "local-add-more-title" : undefined}
    >
      {compact ? (
        <div className="local-life-section-heading">
          <h2 id="local-add-more-title">Add with more detail</h2>
        </div>
      ) : (
        <header className="local-demo-section-heading">
          <p className="eyebrow">QUICK CAPTURE</p>
          <h1>Add</h1>
          <p>Choose where this belongs. You can fill in the details next.</p>
        </header>
      )}
      <section className="local-add-grid" aria-label="Things to add">
        {addActions(local).map(
          ({ title, description, to, icon: Icon, tone }) => (
            <Link key={title} to={to} className={`local-add-action ${tone}`}>
              <span>
                <Icon aria-hidden="true" />
              </span>
              <strong>{title}</strong>
              <small>{description}</small>
              <ChevronRight aria-hidden="true" />
            </Link>
          ),
        )}
      </section>
    </Wrapper>
  );
}
