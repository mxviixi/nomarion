import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarCheck2,
  ChevronDown,
  CircleUserRound,
  FileText,
  HeartPulse,
  House,
  Landmark,
  LogOut,
  Map,
  MessageCircle,
  PanelsTopLeft,
  Settings,
  UserRound,
  X,
  Dumbbell,
  CirclePlus,
} from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useNoteNavigation } from "../lib/noteNavigation";
import { preloadNotes, preloadTravel } from "../lib/routePreload";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import { AIChatPanel } from "./AIChatPanel";
import { BrandMark } from "./BrandMark";
import { RoutePlaceholder } from "./RoutePlaceholder";
import { ThemeToggle } from "./ThemeToggle";

const personalSpaces = [
  { to: "/apps/fitness", label: "Fitness", icon: Dumbbell },
  ...(import.meta.env.VITE_HEALTH_ENABLED === "true"
    ? [{ to: "/apps/health", label: "Health", icon: HeartPulse }]
    : []),
];
const householdSpaces = [
  { to: "/apps/finance", label: "Finance", icon: Landmark },
  { to: "/apps/travel", label: "Travel", icon: Map },
  { to: "/apps/home", label: "Home", icon: House },
  { to: "/notes", label: "Notes", icon: FileText },
];
function SpaceLink({
  to,
  label,
  icon: Icon,
}: (typeof householdSpaces)[number]) {
  return (
    <NavLink
      to={to}
      className="life-space-link"
      onPointerEnter={
        to === "/notes"
          ? preloadNotes
          : to === "/apps/travel"
            ? preloadTravel
            : undefined
      }
      onFocus={
        to === "/notes"
          ? preloadNotes
          : to === "/apps/travel"
            ? preloadTravel
            : undefined
      }
    >
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </NavLink>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { signOut } = useAuth();
  const {
    households,
    current,
    setCurrentId,
    membership,
    loading,
    error,
    refresh,
  } = useHouseholds();
  const location = useLocation();
  const guard = useNoteNavigation();
  const [youOpen, setYouOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const youDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => setYouOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    if (youOpen) youDialog.current?.showModal();
    else youDialog.current?.close();
  }, [youOpen]);
  async function leave() {
    setActionError("");
    try {
      await signOut();
    } catch (reason) {
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Sign out failed. Please try again.",
      );
    }
  }
  const todayActive = location.pathname === "/";
  const lifeActive = location.pathname === "/life";
  const addActive = location.pathname === "/add";
  const memberName = membership?.profile?.display_name || "Your account";
  return (
    <div className="shell life-shell">
      <aside>
        <Link to="/" className="logo">
          <BrandMark className="small" />
          <span>Nomarion</span>
        </Link>
        <nav className="life-primary-nav" aria-label="Primary">
          <Link to="/" className={todayActive ? "active" : ""}>
            <CalendarCheck2 />
            <span>Today</span>
          </Link>
          <Link to="/life" className={lifeActive ? "active" : ""}>
            <PanelsTopLeft />
            <span>Life</span>
          </Link>
          <Link to="/add" className={addActive ? "active" : ""}>
            <CirclePlus />
            <span>Add</span>
          </Link>
        </nav>
        <div className="life-nav-group">
          <span>Personal</span>
          <nav aria-label="Personal spaces">
            {personalSpaces.map((space) => (
              <SpaceLink key={space.to} {...space} />
            ))}
          </nav>
        </div>
        <div className="life-nav-group">
          <span>{current?.name ?? "Household"}</span>
          <nav aria-label="Household spaces">
            {householdSpaces.map((space) => (
              <SpaceLink key={space.to} {...space} />
            ))}
          </nav>
        </div>
        <div className="life-sidebar-footer">
          <label className="life-household-selector">
            <span>Household context</span>
            {households.length > 1 ? (
              <span className="life-select-wrap">
                <select
                  aria-label="Household context"
                  value={current?.id ?? ""}
                  onChange={(event) => setCurrentId(event.target.value)}
                >
                  {households.map((household) => (
                    <option key={household.id} value={household.id}>
                      {household.name}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </span>
            ) : (
              <strong>
                {current?.name ?? (loading ? "Household" : "Just you")}
              </strong>
            )}
          </label>
          <NavLink className="life-user-link" to="/account">
            <CircleUserRound />
            <span>
              <strong>{memberName}</strong>
              <small>Settings & account</small>
            </span>
          </NavLink>
          {membership?.is_admin && (
            <NavLink className="life-household-admin" to="/household">
              <Settings /> Manage household
            </NavLink>
          )}
          <div className="aside-actions">
            <ThemeToggle />
            <button onClick={() => void guard.run(leave)}>
              <LogOut /> Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className="content">
        <div className="mobile-header">
          <Link to="/" className="logo">
            <BrandMark className="small" />
            <span>Nomarion</span>
          </Link>
          <span>{current?.name ?? (loading ? "Household" : "Just you")}</span>
        </div>
        {actionError && <p className="notice">{actionError}</p>}
        {error ? (
          <section className="shell-load-error" role="alert">
            <strong>We couldn’t open your spaces.</strong>
            <span>{error}</span>
            <div>
              <button className="secondary" onClick={() => void refresh()}>
                Try again
              </button>
              <button onClick={() => void guard.run(leave)}>Sign out</button>
            </div>
          </section>
        ) : loading ? (
          <RoutePlaceholder label="Preparing your spaces" variant="list" />
        ) : (
          children
        )}
      </div>
      <nav className="bottom-nav life-bottom-nav" aria-label="Main navigation">
        <Link to="/" className={todayActive ? "active" : ""}>
          <CalendarCheck2 />
          <span>Today</span>
        </Link>
        <Link to="/life" className={lifeActive ? "active" : ""}>
          <PanelsTopLeft />
          <span>Life</span>
        </Link>
        <Link to="/add" className={addActive ? "active" : ""}>
          <CirclePlus />
          <span>Add</span>
        </Link>
        <NavLink to="/ai">
          <MessageCircle />
          <span>Luna</span>
        </NavLink>
        <button
          className={
            location.pathname === "/account" ||
            location.pathname === "/household"
              ? "active"
              : ""
          }
          onClick={() => setYouOpen(true)}
          aria-haspopup="dialog"
        >
          <UserRound />
          <span>You</span>
        </button>
      </nav>
      <dialog
        className="mobile-more-dialog"
        ref={youDialog}
        onCancel={() => setYouOpen(false)}
        aria-labelledby="mobile-you-title"
      >
        <header>
          <h2 id="mobile-you-title">You</h2>
          <button
            className="secondary"
            aria-label="Close account menu"
            onClick={() => setYouOpen(false)}
          >
            <X />
          </button>
        </header>
        <div className="household-identity">
          <span>Current household</span>
          <strong>{current?.name ?? "Just you"}</strong>
        </div>
        {households.length > 1 && (
          <label>
            Switch household
            <select
              value={current?.id ?? ""}
              onChange={(event) => setCurrentId(event.target.value)}
            >
              {households.map((household) => (
                <option key={household.id} value={household.id}>
                  {household.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <nav>
          {membership?.is_admin && (
            <NavLink to="/household">
              <Settings /> Household settings
            </NavLink>
          )}
          <NavLink to="/account">
            <UserRound /> Account & settings
          </NavLink>
        </nav>
        <ThemeToggle />
        <button onClick={() => void guard.run(leave)}>
          <LogOut /> Sign out
        </button>
      </dialog>
      <AIChatPanel />
    </div>
  );
}
