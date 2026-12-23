import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  LifeBuoy,
  LockKeyhole,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ConnectedTodayView } from "../components/ConnectedTodayView";
import { ConnectedPlanningManager } from "../components/ConnectedPlanningManager";
import { ConnectedInboxManager } from "../components/ConnectedInboxManager";
import type { PrioritizedAgendaItem } from "../lib/agenda";
import type { DailyCapacity, ItemPreference } from "../lib/dailyPlanning";
import { LifeCapture } from "../components/LifeCapture";
import { ThemeToggle } from "../components/ThemeToggle";
import { LIFE_SPACES, lifeOwnershipLabel } from "../lib/apps";
import { useAuth } from "../lib/auth";
import { createConnectedCaptureService } from "../lib/connectedCapture";
import { useConnectedAgenda } from "../lib/connectedAgendaReact";
import { fitnessService } from "../lib/fitness";
import { homeService } from "../lib/home";
import { useHouseholds } from "../lib/households";
import { lifePlanningService, newLifeRequestId } from "../lib/lifePlanning";
import type { LifeRecoveryAction, LifeSource } from "../lib/lifePlanning";
import { useNoteNavigation } from "../lib/noteNavigation";
import { notesService } from "../lib/notes";
import { publicContact, publicInformation } from "../lib/publicInformation";

function localDate() {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function dateHeading(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

export function ConnectedToday() {
  const agenda = useConnectedAgenda();
  const { user } = useAuth();
  const { current } = useHouseholds();
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const requestIds = useRef(new Map<string, string>());
  const [capacity, setCapacity] = useState<DailyCapacity>({
    maxItems: 3,
    maxMinutes: 90,
  });
  const [capacityVersion, setCapacityVersion] = useState(0);
  const [preferences, setPreferences] = useState<
    Record<string, ItemPreference>
  >({});
  const [planningNotice, setPlanningNotice] = useState("");
  const [savingCapacity, setSavingCapacity] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const planningGeneration = useRef(0);
  const recoveryPlans = useRef(
    new Map<
      string,
      Array<{
        requestId: string;
        source: LifeSource;
        sourceId: string;
        preferenceVersion: number;
        confirmed: boolean;
      }>
    >(),
  );
  const today = localDate();
  const planningContext = useMemo(
    () =>
      user && current
        ? { householdId: current.id, userId: user.id, viewerId: user.id }
        : null,
    [current?.id, user?.id],
  );
  const loadPlanning = async () => {
    if (!planningContext) return;
    const generation = ++planningGeneration.current;
    try {
      const [savedCapacity, savedPreferences] = await Promise.all([
        lifePlanningService.getDailyCapacity(planningContext),
        lifePlanningService.listPreferences(planningContext),
      ]);
      if (generation !== planningGeneration.current) return;
      setCapacity(savedCapacity ?? { maxItems: 3, maxMinutes: 90 });
      setCapacityVersion(savedCapacity?.version ?? 0);
      setPreferences(
        Object.fromEntries(
          savedPreferences.map((preference) => [
            `${preference.source}:${preference.sourceId}`,
            {
              sourceKey: `${preference.source}:${preference.sourceId}`,
              pinnedDate: preference.pinnedDate,
              deferUntil: preference.deferUntil,
              waiting: preference.waiting,
              discarded: preference.discarded,
            },
          ]),
        ),
      );
    } catch {
      if (generation === planningGeneration.current)
        setPlanningNotice(
          "Planning preferences are unavailable. Defaults are shown.",
        );
    }
  };
  useEffect(() => {
    planningGeneration.current += 1;
    setCapacity({ maxItems: 3, maxMinutes: 90 });
    setCapacityVersion(0);
    setPreferences({});
    setPlanningNotice("");
    recoveryPlans.current.clear();
    if (!planningContext) return;
    void loadPlanning();
    return lifePlanningService.subscribe(
      planningContext,
      () => void loadPlanning(),
    );
  }, [planningContext?.householdId, planningContext?.userId]);

  const saveCapacity = async (next: DailyCapacity) => {
    if (!planningContext) return;
    const key = `capacity:${capacityVersion}:${next.maxItems}:${next.maxMinutes}`;
    const requestId = requestIds.current.get(key) ?? newLifeRequestId();
    requestIds.current.set(key, requestId);
    setSavingCapacity(true);
    setPlanningNotice("");
    try {
      const saved = await lifePlanningService.saveDailyCapacity(
        planningContext,
        requestId,
        {
          version: capacityVersion,
          maxItems: next.maxItems,
          maxMinutes: next.maxMinutes,
        },
      );
      requestIds.current.delete(key);
      setCapacity({ maxItems: saved.maxItems, maxMinutes: saved.maxMinutes });
      setCapacityVersion(saved.version);
      setPlanningNotice("Daily capacity saved.");
    } catch {
      setPlanningNotice(
        "Capacity was not confirmed. Retry will reuse the same request.",
      );
    } finally {
      setSavingCapacity(false);
    }
  };

  const recoverOverdue = async (
    action: LifeRecoveryAction,
    rescheduleDate?: string,
  ) => {
    if (!planningContext || !agenda.result) return;
    const allowedSources: Record<LifeRecoveryAction, LifeSource[]> = {
      "keep-today": ["home", "fitness", "travel", "inbox", "routine"],
      waiting: ["home", "fitness", "travel", "inbox", "routine"],
      reschedule: ["home", "inbox", "routine"],
      discard: ["home", "inbox"],
    };
    const eligible = agenda.result.snapshot.overdue.filter(
      (item): item is PrioritizedAgendaItem & { source: LifeSource } =>
        allowedSources[action].includes(item.source as LifeSource) &&
        !preferences[item.id]?.waiting &&
        !preferences[item.id]?.discarded,
    );
    if (!eligible.length) {
      setPlanningNotice("No overdue items support that recovery action.");
      return;
    }
    if (action === "reschedule" && !rescheduleDate) {
      setPlanningNotice("Choose a date before moving overdue items.");
      return;
    }
    // The plan key deliberately excludes the shrinking visible item set. After
    // partial success, confirmed rows disappear from Today; failed steps must
    // still resume with their original request identities and versions.
    const key = `recovery:${action}:${rescheduleDate ?? ""}`;
    let steps = recoveryPlans.current.get(key);
    if (!steps) {
      let savedPreferences;
      try {
        savedPreferences =
          await lifePlanningService.listPreferences(planningContext);
      } catch {
        setPlanningNotice("Recovery preferences could not be loaded.");
        return;
      }
      const versions = new Map(
        savedPreferences.map((preference) => [
          `${preference.source}:${preference.sourceId}`,
          preference.version,
        ]),
      );
      steps = eligible.map((item) => ({
        requestId: newLifeRequestId(),
        source: item.source,
        sourceId: item.sourceId,
        preferenceVersion: versions.get(item.id) ?? 0,
        confirmed: false,
      }));
      recoveryPlans.current.set(key, steps);
    }
    setRecovering(true);
    setPlanningNotice("");
    let failed = 0;
    for (const step of steps) {
      if (step.confirmed) continue;
      try {
        await lifePlanningService.recover(planningContext, step.requestId, {
          action,
          today,
          ...(rescheduleDate ? { rescheduleDate } : {}),
          items: [
            {
              source: step.source,
              sourceId: step.sourceId,
              preferenceVersion: step.preferenceVersion,
            },
          ],
        });
        step.confirmed = true;
      } catch {
        failed += 1;
      }
    }
    const confirmed = steps.filter((step) => step.confirmed).length;
    if (!failed) recoveryPlans.current.delete(key);
    await loadPlanning();
    setPlanningNotice(
      failed
        ? `${confirmed} saved; ${failed} still need retry. Confirmed items will not replay.`
        : `${confirmed} overdue ${confirmed === 1 ? "item" : "items"} updated.`,
    );
    setRecovering(false);
  };
  const complete = async (item: PrioritizedAgendaItem) => {
    if (!user || !current || item.sourceVersion == null) {
      setActionError("This item changed. Refresh Today before trying again.");
      return;
    }
    if (item.source !== "inbox" && item.source !== "routine") {
      setActionError("Open this item in its space to complete it.");
      return;
    }
    const key = `complete:${item.id}:${item.sourceVersion}`;
    const requestId = requestIds.current.get(key) ?? newLifeRequestId();
    requestIds.current.set(key, requestId);
    setPendingItemId(item.id);
    setActionError("");
    const context = {
      householdId: current.id,
      userId: user.id,
      viewerId: user.id,
    };
    try {
      if (item.source === "inbox") {
        await lifePlanningService.setInboxState(context, requestId, {
          id: item.sourceId,
          version: item.sourceVersion,
          state: "complete",
        });
      } else {
        await lifePlanningService.setRoutineRunState(context, requestId, {
          id: item.sourceId,
          version: item.sourceVersion,
          state: "complete",
        });
      }
      requestIds.current.delete(key);
      await agenda.refresh();
    } catch {
      setActionError(
        "Completion was not confirmed. Try again; the same request will be reused.",
      );
    } finally {
      setPendingItemId(null);
    }
  };
  return (
    <main className="local-demo-page local-today">
      <header className="local-demo-section-heading">
        <p className="eyebrow">{dateHeading(today).toUpperCase()}</p>
        <h1>Your life today</h1>
        <p>One trusted view across your enabled spaces.</p>
      </header>
      <ConnectedTodayView
        agenda={agenda}
        action={{
          canComplete: (item) =>
            item.source === "inbox" || item.source === "routine",
          complete,
          pendingItemId,
          error: actionError,
        }}
        planning={{
          capacity,
          preferences,
          savingCapacity,
          recovering,
          notice: planningNotice,
          saveCapacity,
          recoverOverdue,
        }}
      />
      {user && current && (
        <ConnectedPlanningManager
          context={{
            householdId: current.id,
            userId: user.id,
            viewerId: user.id,
          }}
          agenda={agenda}
        />
      )}
    </main>
  );
}

export function ConnectedLife() {
  const { current, members } = useHouseholds();
  const memberCount = Math.max(1, members.length);
  return (
    <main className="local-demo-page local-life">
      <header className="local-demo-section-heading">
        <p className="eyebrow">ALL YOUR SPACES</p>
        <h1>Life</h1>
        <p>Personal records, plans and everyday details in one place.</p>
      </header>
      {(["personal", "plans-home"] as const).map((group) => (
        <section className="local-life-section" key={group}>
          <div className="local-life-section-heading">
            <h2>{group === "personal" ? "Personal" : "Plans & home"}</h2>
            <span>{current?.name ?? "Your household"}</span>
          </div>
          <div className="local-life-grid">
            {LIFE_SPACES.filter((space) => space.group === group).map(
              (space) => {
                const enabled =
                  (space.id !== "travel" ||
                    import.meta.env.VITE_TRAVEL_ENABLED === "true") &&
                  (space.id !== "health" ||
                    import.meta.env.VITE_HEALTH_ENABLED === "true");
                const Icon = space.icon;
                const content = (
                  <>
                    <span className={`local-life-space-icon ${space.id}`}>
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="local-life-space-copy">
                      <strong>{space.name}</strong>
                      <small>{space.summary}</small>
                    </span>
                    <span className="local-life-space-scope">
                      {space.ownership === "household" ? (
                        <UsersRound />
                      ) : (
                        <LockKeyhole />
                      )}
                      {lifeOwnershipLabel(space, memberCount)}
                    </span>
                    {enabled ? (
                      <ChevronRight
                        className="local-life-chevron"
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="local-life-coming-soon">
                        Coming soon
                      </span>
                    )}
                  </>
                );
                return enabled ? (
                  <Link
                    className="local-life-space"
                    to={space.path}
                    key={space.id}
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="local-life-space is-muted" key={space.id}>
                    {content}
                  </div>
                );
              },
            )}
          </div>
        </section>
      ))}
      <Link className="local-life-luna" to="/ai">
        <Sparkles aria-hidden="true" />
        <span>
          <strong>Ask Luna</strong>
          <small>Think across your enabled live spaces</small>
        </span>
        <ChevronRight aria-hidden="true" />
      </Link>
    </main>
  );
}

export function ConnectedAdd() {
  const { user } = useAuth();
  const { current, members } = useHouseholds();
  const agenda = useConnectedAgenda();
  const navigate = useNavigate();
  const service = useMemo(
    () =>
      user && current
        ? createConnectedCaptureService({
            life: lifePlanningService,
            home: homeService,
            notes: notesService,
            fitness: fitnessService,
            context: {
              householdId: current.id,
              userId: user.id,
              viewerId: user.id,
            },
          })
        : null,
    [current?.id, user?.id],
  );
  if (!service || !current || !user) {
    return (
      <main className="local-demo-page local-add">
        <h1>Add</h1>
        <p role="status">Choose an account and household before capturing.</p>
      </main>
    );
  }
  const timezone =
    agenda.context?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    "UTC";
  return (
    <main className="local-demo-page local-add">
      <header className="local-demo-section-heading">
        <p className="eyebrow">ONE PLACE TO CAPTURE</p>
        <h1>Add</h1>
        <p>Choose where this belongs and who can see it before saving.</p>
      </header>
      <LifeCapture
        heading="Capture what matters"
        householdLabel={current.name}
        members={members.map((member) => ({
          id: member.user_id,
          name: member.profile?.display_name ?? "Household member",
        }))}
        timezone={timezone}
        supports={service.supports}
        submit={service.capture}
        createRequestId={newLifeRequestId}
        onCancel={() => navigate("/")}
      />
      <ConnectedInboxManager
        context={{
          householdId: current.id,
          userId: user.id,
          viewerId: user.id,
        }}
        service={lifePlanningService}
        createRequestId={newLifeRequestId}
      />
    </main>
  );
}

export function ConnectedYou() {
  const { user, signOut } = useAuth();
  const { current, membership } = useHouseholds();
  const guard = useNoteNavigation();
  const [error, setError] = useState("");
  return (
    <main className="local-demo-page local-settings">
      <header className="local-demo-section-heading">
        <p className="eyebrow">YOUR ACCOUNT</p>
        <h1>You</h1>
        <p>Your profile, household, preferences and help.</p>
      </header>
      <section className="local-demo-panel">
        <p className="local-settings-label">SIGNED IN</p>
        <strong>
          {membership?.profile?.display_name ?? user?.email ?? "Your account"}
        </strong>
        <p className="muted">{current?.name ?? "Your household"}</p>
      </section>
      <section className="local-demo-panel">
        <h2>Appearance</h2>
        <ThemeToggle className="secondary local-settings-theme-toggle" />
      </section>
      <section className="local-demo-panel local-settings-links">
        <h2>Account & household</h2>
        <Link to="/account">
          <UserRound />
          <span>Account & settings</span>
          <ChevronRight />
        </Link>
        {membership?.is_admin && (
          <Link to="/household">
            <Settings />
            <span>Manage household</span>
            <ChevronRight />
          </Link>
        )}
      </section>
      <section className="local-demo-panel local-settings-links">
        <h2>Privacy & help</h2>
        <Link to="/you/privacy">
          <ShieldCheck />
          <span>Privacy notice</span>
          <ChevronRight />
        </Link>
        <Link to="/you/support">
          <LifeBuoy />
          <span>Support</span>
          <ChevronRight />
        </Link>
        <Link to="/you/delete-account">
          <Trash2 />
          <span>Account deletion help</span>
          <ChevronRight />
        </Link>
      </section>
      <button
        type="button"
        className="secondary"
        onClick={() =>
          void guard.run(async () => {
            setError("");
            try {
              await signOut();
            } catch {
              setError("Sign out failed. Please try again.");
            }
          })
        }
      >
        <LogOut /> Sign out
      </button>
      {error && (
        <p className="form-message" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

export function ConnectedInformation() {
  const { pageId } = useParams();
  const page = publicInformation.find((item) => item.path === `/${pageId}`);
  if (!page) return <Navigate to="/you" replace />;
  return (
    <main className="local-demo-page local-information">
      <Link className="local-information-back" to="/you">
        ← You
      </Link>
      <header className="local-demo-section-heading">
        <p className="eyebrow">INFORMATION &amp; SUPPORT</p>
        <h1>{page.title}</h1>
      </header>
      <aside
        className="local-demo-panel local-information-draft"
        aria-label="Draft status"
      >
        <strong>Draft information</strong>
        <p>
          Contact and policy details still need verification before release.
        </p>
      </aside>
      {page.sections.map((section) => (
        <section key={section.title}>
          <h2>{section.title}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.steps && (
            <ol>
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </section>
      ))}
      <p>
        <a href={`mailto:${publicContact.email}`}>{publicContact.email}</a>
      </p>
    </main>
  );
}
