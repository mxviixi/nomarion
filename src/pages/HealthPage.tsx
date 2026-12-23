import { HealthHeightFields } from "../components/HealthHeightFields";
import { formatHealthMeasurement } from "../lib/healthMeasurement";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import {
  Activity,
  CalendarDays,
  ChevronRight,
  Download,
  HeartPulse,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { HealthGuide } from "../components/HealthGuide";
import {
  healthUnits as units,
  healthLocalDate as localDate,
} from "../lib/healthGuide";
import { useAuth } from "../lib/auth";
import { healthError, healthService } from "../lib/health";
import type {
  HealthAppointment,
  HealthData,
  HealthObservation,
  HealthObservationKind,
  HealthProfile,
  HealthRecord,
  HealthRecordKind,
  HealthService,
} from "../lib/healthTypes";
import {
  healthObservationLabels,
  healthRecordLabels,
} from "../lib/healthTypes";
import { useHouseholds } from "../lib/households";

type Member = { id: string; name: string };
type Editor =
  | { kind: "observation"; value?: HealthObservation }
  | { kind: "record"; value?: HealthRecord }
  | { kind: "appointment"; value?: HealthAppointment }
  | null;

export function HealthPage() {
  const { current, members, loading, error } = useHouseholds();
  const { user } = useAuth();
  if (loading)
    return (
      <main>
        <p role="status">Opening Health…</p>
      </main>
    );
  if (!current || !user)
    return (
      <main>
        <p role="alert">{error || "Choose a household to open Health."}</p>
      </main>
    );
  return (
    <HealthWorkspace
      key={`${user.id}:${current.id}`}
      household={current.id}
      householdName={current.name}
      userId={user.id}
      members={members.map((member) => ({
        id: member.user_id,
        name: member.profile?.display_name || "Household member",
      }))}
      service={healthService}
    />
  );
}

export function HealthWorkspace({
  household,
  householdName,
  userId,
  members,
  service,
  basePath = "/apps/health",
}: {
  household: string;
  householdName: string;
  userId: string;
  members: Member[];
  service: HealthService;
  basePath?: string;
}) {
  const [directory, setDirectory] = useState<HealthProfile[]>([]);
  const [selected, setSelected] = useState("");
  const [data, setData] = useState<HealthData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor>(null);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [guideData, setGuideData] = useState<HealthData | null>(null);
  const introduced = useRef(new Set<string>());
  const request = useRef(0);
  const alive = useRef(true);
  const { section = "overview" } = useParams();
  const navigate = useNavigate();

  const loadDirectory = useCallback(async () => {
    const token = ++request.current;
    setData(null);
    try {
      const next = await service.load(household, null);
      if (!alive.current || request.current !== token) return;
      setDirectory(next.profiles);
      setSelected((current) =>
        next.profiles.some((profile) => profile.id === current)
          ? current
          : next.profiles.find((profile) => profile.owner_id === userId)?.id ||
            next.profiles[0]?.id ||
            "",
      );
      setError("");
    } catch (cause) {
      if (alive.current && request.current === token)
        setError(healthError(cause));
    }
  }, [household, service, userId]);

  const refresh = useCallback(async () => {
    if (!selected) return;
    const token = ++request.current;
    setData(null);
    try {
      const next = await service.load(household, selected);
      if (!alive.current || request.current !== token) return;
      setDirectory(next.profiles);
      setData(next);
      const currentProfile = next.profiles.find((item) => item.id === selected);
      const owner = currentProfile?.owner_id === userId;
      const manageable =
        owner ||
        next.grants.some(
          (grant) =>
            grant.grantee_id === userId && grant.permission === "manage",
        );
      if (!manageable) setGuideData(null);
      if (
        owner &&
        currentProfile &&
        !currentProfile.guided_entry_seen_at &&
        !introduced.current.has(selected)
      ) {
        introduced.current.add(selected);
        setGuideData(next);
      }
      setError("");
    } catch (cause) {
      if (!alive.current || request.current !== token) return;
      setData(null);
      setEditor(null);
      if (
        cause &&
        typeof cause === "object" &&
        "message" in cause &&
        String(cause.message).includes("ACCESS_DENIED")
      ) {
        setGuideData(null);
      }
      setError(healthError(cause));
    }
  }, [household, selected, service, userId]);

  useEffect(() => {
    alive.current = true;
    void loadDirectory();
    return () => {
      alive.current = false;
      request.current += 1;
    };
  }, [loadDirectory]);
  useEffect(() => {
    if (selected) void refresh();
  }, [selected, refresh]);
  useEffect(() => {
    const reload = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [refresh]);

  const profile = directory.find((item) => item.id === selected);
  const ownProfile = directory.find((item) => item.owner_id === userId);
  const permission =
    profile?.owner_id === userId
      ? "owner"
      : data?.grants.find((grant) => grant.grantee_id === userId)?.permission ||
        "view";
  const canManage = permission === "owner" || permission === "manage";
  const latest = useMemo(() => {
    const map = new Map<HealthObservationKind, HealthObservation>();
    for (const item of data?.observations || [])
      if (!map.has(item.kind)) map.set(item.kind, item);
    return map;
  }, [data]);
  const now = Date.now();
  const upcoming = (data?.appointments || [])
    .filter(
      (item) =>
        item.status === "upcoming" && new Date(item.starts_at).getTime() >= now,
    )
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = (data?.appointments || [])
    .filter(
      (item) =>
        item.status !== "upcoming" || new Date(item.starts_at).getTime() < now,
    )
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));

  async function saved(message: string) {
    setEditor(null);
    setNotice(message);
    await refresh();
  }

  if ((!ownProfile && !selected) || creatingProfile)
    return (
      <HealthSetup
        household={household}
        name={
          members.find((member) => member.id === userId)?.name || "My health"
        }
        service={service}
        done={() => {
          setCreatingProfile(false);
          void loadDirectory();
        }}
      />
    );

  return (
    <main className="health-page health-option-a health-production">
      <header className="health-hero">
        <div>
          <h1>Health</h1>
        </div>
        <HeartPulse size={46} aria-hidden="true" />
      </header>
      {!guideData && (directory.length > 1 || !ownProfile) && (
        <ul
          className="health-member-strip"
          aria-label="Available health profiles"
        >
          {directory.map((item) => (
            <li key={item.id}>
              <button
                aria-pressed={item.id === selected}
                onClick={() => {
                  setData(null);
                  setNotice("");
                  setEditor(null);
                  setSelected(item.id);
                }}
              >
                <HealthInitial name={item.display_name} />
                <span>
                  <strong>{item.display_name}</strong>
                  <small>
                    {item.owner_id === userId ? "You" : "Shared with you"}
                  </small>
                </span>
                {item.owner_id === userId && (
                  <LockKeyhole size={13} aria-label="Your profile" />
                )}
              </button>
            </li>
          ))}
          {!ownProfile && (
            <li>
              <button onClick={() => setCreatingProfile(true)}>
                <Plus size={18} aria-hidden="true" />
                <span>
                  <strong>Create my profile</strong>
                  <small>Private by default</small>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {!guideData && (
        <>
          <section className="health-person-heading">
            <div>
              <HealthInitial name={profile?.display_name || ""} />
              <div>
                <p className="eyebrow">
                  {permission === "owner"
                    ? "YOUR PROFILE"
                    : `${permission.toUpperCase()} ACCESS`}
                </p>
                <h2>{profile?.display_name}</h2>
              </div>
            </div>
            <Link className="health-privacy-button" to={`${basePath}/access`}>
              <HealthPrivacy
                grants={data?.grants || []}
                owner={permission === "owner"}
              />
              <span>
                {permission === "owner" ? "Manage access" : "Access details"}
              </span>
            </Link>
          </section>
          <nav className="health-nav" aria-label="Health sections">
            {[
              ["overview", "Overview"],
              ["records", "Records"],
              ["appointments", "Appointments"],
              ["access", "Access"],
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
        </>
      )}
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          <button className="secondary" onClick={() => void loadDirectory()}>
            Refresh
          </button>
        </div>
      )}
      {notice && (
        <p className="health-notice" role="status">
          {notice}
        </p>
      )}
      {guideData && profile ? (
        <HealthGuide
          key={profile.id}
          household={household}
          profile={profile}
          data={guideData}
          service={service}
          owner={profile.owner_id === userId}
          done={(message) => {
            setGuideData(null);
            setNotice(message);
            navigate(`${basePath}/overview`);
            void refresh();
          }}
          accessLost={() => {
            setGuideData(null);
            setData(null);
            setEditor(null);
            setError(
              "Access to this health profile ended. Its information has been cleared from this screen.",
            );
          }}
        />
      ) : !data ? (
        <p role="status">Loading this private profile…</p>
      ) : (
        <>
          {section === "overview" && (
            <HealthOverview
              data={data}
              latest={latest}
              upcoming={upcoming}
              canManage={canManage}
              basePath={basePath}
              add={setEditor}
              guide={() => {
                setNotice("");
                setGuideData(data);
              }}
            />
          )}
          {section === "records" && (
            <HealthRecords data={data} canManage={canManage} edit={setEditor} />
          )}
          {section === "appointments" && (
            <HealthAppointments
              upcoming={upcoming}
              past={past}
              canManage={canManage}
              edit={setEditor}
            />
          )}
          {section === "access" && profile && (
            <HealthAccess
              key={profile.id}
              household={household}
              profile={profile}
              grants={data.grants}
              members={members}
              userId={userId}
              service={service}
              refresh={refresh}
              setNotice={setNotice}
              profileDeleted={async () => {
                setSelected("");
                setNotice("Your health profile and its records were deleted.");
                await loadDirectory();
                navigate(`${basePath}/overview`);
              }}
            />
          )}
          {!["overview", "records", "appointments", "access"].includes(
            section,
          ) && (
            <section className="health-card">
              <h2>Page not found</h2>
              <button onClick={() => navigate(`${basePath}/overview`)}>
                Open overview
              </button>
            </section>
          )}
        </>
      )}
      {editor &&
        profile &&
        (editor.kind === "observation" ? (
          <ObservationForm
            household={household}
            profile={profile}
            service={service}
            value={editor.value}
            close={() => setEditor(null)}
            done={() => saved("Health entry saved.")}
          />
        ) : editor.kind === "record" ? (
          <RecordForm
            household={household}
            profile={profile}
            service={service}
            value={editor.value}
            close={() => setEditor(null)}
            done={() => saved("Health record saved.")}
          />
        ) : (
          <AppointmentForm
            household={household}
            profile={profile}
            service={service}
            value={editor.value}
            close={() => setEditor(null)}
            done={() => saved("Appointment saved.")}
          />
        ))}
    </main>
  );
}

function HealthInitial({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <span className="health-avatar sage" aria-hidden="true">
      {initials || "H"}
    </span>
  );
}

function HealthPrivacy({
  grants,
  owner,
}: {
  grants: HealthData["grants"];
  owner: boolean;
}) {
  if (!owner)
    return (
      <span className="health-privacy-pill shared">
        <ShieldCheck size={14} />
        Shared with you
      </span>
    );
  return (
    <span className={`health-privacy-pill ${grants.length ? "shared" : ""}`}>
      {grants.length ? <ShieldCheck size={14} /> : <LockKeyhole size={14} />}
      {grants.length ? `Shared with ${grants.length}` : "Private"}
    </span>
  );
}

function HealthOverview({
  data,
  latest,
  upcoming,
  canManage,
  basePath,
  add,
  guide,
}: {
  data: HealthData;
  latest: Map<HealthObservationKind, HealthObservation>;
  upcoming: HealthAppointment[];
  canManage: boolean;
  basePath: string;
  add: (value: Editor) => void;
  guide: () => void;
}) {
  const cards: HealthObservationKind[] = [
    "weight",
    "blood_pressure",
    "heart_rate",
    "sleep",
  ];
  const medication = data.records.filter(
    (item) => item.kind === "medication" && item.status === "active",
  );
  return (
    <>
      <div className="health-command-bar">
        <p>
          <ShieldCheck size={17} />
          Shared by permission only.
        </p>
        {canManage && (
          <div className="health-command-actions">
            <button className="secondary" onClick={guide}>
              Guided update
            </button>
            <button onClick={() => add({ kind: "observation" })}>
              <Plus size={17} /> Add health entry
            </button>
          </div>
        )}
      </div>
      <p className="health-safety-copy">
        Personal records only. No medical advice or emergency monitoring. For
        care, contact a healthcare professional or emergency services.
      </p>
      <div className="health-dashboard-grid">
        <section className="health-card health-span-2">
          <header>
            <div>
              <p className="eyebrow">LATEST</p>
              <h2>Health snapshot</h2>
            </div>
            <Link className="health-text-button" to={`${basePath}/records`}>
              View history
            </Link>
          </header>
          {latest.size ? (
            <div className="health-stat-grid">
              {cards.map((kind) => (
                <HealthStat key={kind} item={latest.get(kind)} kind={kind} />
              ))}
            </div>
          ) : (
            <HealthEmpty
              icon={<Activity />}
              title="No measurements yet"
              text="Add a measurement when you are ready."
            />
          )}
        </section>
        <section className="health-card">
          <header>
            <div>
              <p className="eyebrow">NEXT UP</p>
              <h2>Appointments</h2>
            </div>
            <CalendarDays />
          </header>
          {upcoming[0] ? (
            <AppointmentRow item={upcoming[0]} />
          ) : (
            <p className="health-muted">No upcoming appointments.</p>
          )}
          {canManage && (
            <button
              className="health-wide-button"
              onClick={() => add({ kind: "appointment" })}
            >
              <Plus size={16} /> Add appointment
            </button>
          )}
        </section>
        <section className="health-card">
          <header>
            <div>
              <p className="eyebrow">MEDICATIONS</p>
              <h2>Current</h2>
            </div>
            <span className="health-count">{medication.length}</span>
          </header>
          {medication.slice(0, 3).map((item) => (
            <button
              className="health-record-row"
              key={item.id}
              onClick={() => add({ kind: "record", value: item })}
            >
              <span>
                <strong>{item.title}</strong>
                <small>
                  {item.detail}
                  {item.schedule ? ` · ${item.schedule}` : ""}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!medication.length && (
            <p className="health-muted">No current medications listed.</p>
          )}
          {canManage && (
            <button
              className="health-text-button"
              onClick={() => add({ kind: "record" })}
            >
              Add health record
            </button>
          )}
        </section>
      </div>
    </>
  );
}

function HealthStat({
  item,
  kind,
}: {
  item?: HealthObservation;
  kind: HealthObservationKind;
}) {
  if (!item)
    return (
      <article>
        <span>{healthObservationLabels[kind]}</span>
        <strong>—</strong>
        <p>No entry</p>
      </article>
    );
  const value =
    item.value_text ||
    `${item.value_primary ?? ""}${item.value_secondary == null ? "" : `/${item.value_secondary}`}`;
  return (
    <article>
      <span>{healthObservationLabels[kind]}</span>
      <strong>
        {value} {item.unit && <small>{item.unit}</small>}
      </strong>
      <p>
        {new Date(item.observed_at).toLocaleDateString()} · {item.source}
      </p>
    </article>
  );
}

function HealthRecords({
  data,
  canManage,
  edit,
}: {
  data: HealthData;
  canManage: boolean;
  edit: (value: Editor) => void;
}) {
  return (
    <section className="health-section">
      <header className="health-section-header">
        <div>
          <p className="eyebrow">PERSONAL RECORD</p>
          <h2>Measurements and care details</h2>
        </div>
        {canManage && (
          <div>
            <button
              className="secondary"
              onClick={() => edit({ kind: "record" })}
            >
              <Plus size={16} /> Add record
            </button>
            <button onClick={() => edit({ kind: "observation" })}>
              <Plus size={16} /> Add measurement
            </button>
          </div>
        )}
      </header>
      <div className="health-record-columns">
        <section className="health-card">
          <h3>Measurements</h3>
          {data.observations.map((item) => (
            <button
              className="health-record-row"
              key={item.id}
              disabled={!canManage}
              onClick={() =>
                canManage && edit({ kind: "observation", value: item })
              }
            >
              <span>
                <strong>{healthObservationLabels[item.kind]}</strong>
                <small>
                  {new Date(item.observed_at).toLocaleString()} · {item.source}
                </small>
              </span>
              <span>
                {formatHealthMeasurement(
                  item.kind,
                  item.value_primary,
                  item.value_secondary,
                  item.value_text,
                  item.unit,
                )}
              </span>
            </button>
          ))}
          {!data.observations.length && (
            <p className="health-muted">No measurements recorded.</p>
          )}
        </section>
        <section className="health-card">
          <h3>Care details</h3>
          {data.records.map((item) => (
            <button
              className="health-record-row"
              key={item.id}
              disabled={!canManage}
              onClick={() => canManage && edit({ kind: "record", value: item })}
            >
              <span>
                <strong>{item.title}</strong>
                <small>
                  {healthRecordLabels[item.kind]} · {item.status}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!data.records.length && (
            <p className="health-muted">No care details recorded.</p>
          )}
        </section>
      </div>
    </section>
  );
}

function HealthAppointments({
  upcoming,
  past,
  canManage,
  edit,
}: {
  upcoming: HealthAppointment[];
  past: HealthAppointment[];
  canManage: boolean;
  edit: (value: Editor) => void;
}) {
  return (
    <section className="health-section">
      <header className="health-section-header">
        <div>
          <p className="eyebrow">CARE CALENDAR</p>
          <h2>Appointments</h2>
        </div>
        {canManage && (
          <button onClick={() => edit({ kind: "appointment" })}>
            <Plus size={16} /> Add appointment
          </button>
        )}
      </header>
      <section className="health-card">
        <h3>Upcoming</h3>
        {upcoming.map((item) => (
          <AppointmentRow
            key={item.id}
            item={item}
            open={
              canManage
                ? () => edit({ kind: "appointment", value: item })
                : undefined
            }
          />
        ))}
        {!upcoming.length && (
          <p className="health-muted">No upcoming appointments.</p>
        )}
      </section>
      <section className="health-card">
        <h3>Past and cancelled</h3>
        {past.map((item) => (
          <AppointmentRow
            key={item.id}
            item={item}
            open={
              canManage
                ? () => edit({ kind: "appointment", value: item })
                : undefined
            }
          />
        ))}
        {!past.length && <p className="health-muted">No past appointments.</p>}
      </section>
    </section>
  );
}

function AppointmentRow({
  item,
  open,
}: {
  item: HealthAppointment;
  open?: () => void;
}) {
  const date = new Date(item.starts_at);
  return (
    <article className="health-appointment-row">
      <time dateTime={item.starts_at}>
        <span>
          {date.toLocaleString(undefined, { month: "short" }).toUpperCase()}
        </span>
        <strong>{date.getDate()}</strong>
      </time>
      <div>
        <h3>{item.title}</h3>
        <p>{item.clinician || "Clinician not listed"}</p>
        <small>
          {date.toLocaleString()} · {item.facility || "Location not listed"} ·{" "}
          {item.status.replace("_", " ")}
        </small>
      </div>
      {open && (
        <button
          className="health-icon-button"
          onClick={open}
          aria-label={`Edit ${item.title}`}
        >
          <ChevronRight />
        </button>
      )}
    </article>
  );
}

function HealthEmpty({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="health-empty">
      {icon}
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function HealthSetup({
  household,
  name,
  service,
  done,
}: {
  household: string;
  name: string;
  service: HealthService;
  done: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await service.mutate(
        household,
        null,
        crypto.randomUUID(),
        "profile_create",
        {
          display_name: name,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          adult_confirmed: confirmed,
          consent_version: "health-v1",
        },
      );
      done();
    } catch (cause) {
      setError(healthError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="health-page health-production">
      <section className="health-card health-setup">
        <LockKeyhole size={34} />
        <p className="eyebrow">PRIVATE BY DEFAULT</p>
        <h1>Create your personal Health profile.</h1>
        <p>
          Your record belongs to you. Household membership and administrator
          status do not grant access. You can explicitly share with named adults
          later.
        </p>
        <p>
          Nomarion stores what you enter for personal use. It does not provide
          this service for a healthcare company, use Health data for AI or
          advertising, give medical advice, or monitor emergencies. You can
          correct, export, share, revoke, or delete your information.
        </p>
        <form onSubmit={submit}>
          <label className="health-consent">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              required
            />
            <span>
              <strong>
                I confirm I am at least 18 and am creating my own profile.
              </strong>
              <small>
                Health currently does not support child or dependent profiles.
              </small>
            </span>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy || !confirmed}>
            {busy ? "Creating private profile…" : "Create my private profile"}
          </button>
        </form>
      </section>
    </main>
  );
}

function HealthAccess({
  household,
  profile,
  grants,
  members,
  userId,
  service,
  refresh,
  setNotice,
  profileDeleted,
}: {
  household: string;
  profile: HealthProfile;
  grants: HealthData["grants"];
  members: Member[];
  userId: string;
  service: HealthService;
  refresh: () => Promise<void>;
  setNotice: (value: string) => void;
  profileDeleted: () => Promise<void>;
}) {
  const owner = profile.owner_id === userId;
  const [draft, setDraft] = useState<
    Record<string, "none" | "view" | "manage">
  >(() =>
    Object.fromEntries(
      members
        .filter((m) => m.id !== userId)
        .map((m) => [
          m.id,
          grants.find((g) => g.grantee_id === m.id)?.permission || "none",
        ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      for (const member of members.filter((m) => m.id !== userId)) {
        const before =
          grants.find((g) => g.grantee_id === member.id)?.permission || "none";
        const after = draft[member.id] || "none";
        if (before === after) continue;
        await service.mutate(
          household,
          profile.id,
          crypto.randomUUID(),
          after === "none" ? "grant_revoke" : "grant_set",
          {
            grantee_id: member.id,
            ...(after !== "none" ? { permission: after } : {}),
          },
        );
      }
      setNotice("Health access updated.");
      await refresh();
    } catch (cause) {
      setError(healthError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function exportProfile() {
    setBusy(true);
    setError("");
    try {
      const exported = await service.exportProfile(household, profile.id);
      const blob = new Blob([JSON.stringify(exported, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `nomarion-health-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice("A private copy of your health data was downloaded.");
    } catch (cause) {
      setError(healthError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function deleteProfile() {
    setBusy(true);
    setError("");
    try {
      await service.deleteProfile(household, profile.id, confirmation);
      await profileDeleted();
    } catch (cause) {
      setError(healthError(cause));
    } finally {
      setBusy(false);
    }
  }
  if (!owner)
    return (
      <section className="health-card health-access">
        <ShieldCheck />
        <h2>Shared with you</h2>
        <p>
          You have{" "}
          {grants.find((g) => g.grantee_id === userId)?.permission || "view"}{" "}
          access. Only the profile owner can change sharing.
        </p>
      </section>
    );
  return (
    <section className="health-card health-access">
      <p className="eyebrow">ACCESS</p>
      <h2>Choose who can see your health.</h2>
      <p className="health-muted">
        Your profile starts private. Household administrators receive no
        automatic access.
      </p>
      {members
        .filter((m) => m.id !== userId)
        .map((member) => (
          <label className="health-share-person" key={member.id}>
            <HealthInitial name={member.name} />
            <span>
              <strong>{member.name}</strong>
              <small>Named household member</small>
            </span>
            <select
              aria-label={`Access for ${member.name}`}
              value={draft[member.id] || "none"}
              onChange={(e) =>
                setDraft((current) => ({
                  ...current,
                  [member.id]: e.target.value as "none" | "view" | "manage",
                }))
              }
            >
              <option value="none">No access</option>
              <option value="view">Can view</option>
              <option value="manage">Can manage records</option>
            </select>
          </label>
        ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy} onClick={() => void save()}>
        {busy ? "Saving access…" : "Save access"}
      </button>
      <section
        className="health-data-controls"
        aria-labelledby="health-data-title"
      >
        <h3 id="health-data-title">Your data</h3>
        <p className="health-muted">
          Download a JSON copy at any time. The file can contain sensitive
          information, so store it securely.
        </p>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void exportProfile()}
        >
          <Download size={16} aria-hidden="true" /> Export my data
        </button>
        <div className="health-danger-zone">
          <Trash2 size={18} aria-hidden="true" />
          <div>
            <h3>Delete health profile</h3>
            <p>
              Permanently deletes all health records, appointments, sharing, and
              access history. This cannot be undone.
            </p>
            <label>
              Type <strong>DELETE MY HEALTH PROFILE</strong> to confirm
              <input
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
              />
            </label>
            <button
              className="danger"
              disabled={busy || confirmation !== "DELETE MY HEALTH PROFILE"}
              onClick={() => void deleteProfile()}
            >
              Permanently delete
            </button>
          </div>
        </div>
      </section>
    </section>
  );
}

function DialogShell({
  title,
  close,
  children,
  submit,
  busy,
  error,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  submit: (event: React.FormEvent) => void;
  busy: boolean;
  error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="health-dialog"
      aria-label={title}
      onClose={close}
    >
      <header>
        <div>
          <p className="eyebrow">PRIVATE HEALTH RECORD</p>
          <h2>{title}</h2>
        </div>
        <LockKeyhole />
      </header>
      <form onSubmit={submit}>
        {children}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button
            className="secondary"
            type="button"
            onClick={() => ref.current?.close()}
          >
            Cancel
          </button>
          <button disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </footer>
      </form>
    </dialog>
  );
}

function ObservationForm({
  household,
  profile,
  service,
  value,
  close,
  done,
}: {
  household: string;
  profile: HealthProfile;
  service: HealthService;
  value?: HealthObservation;
  close: () => void;
  done: () => void;
}) {
  const [kind, setKind] = useState<HealthObservationKind>(
    value?.kind || "weight",
  );
  const [primary, setPrimary] = useState(
    value?.value_primary?.toString() || "",
  );
  const [secondary, setSecondary] = useState(
    value?.value_secondary?.toString() || "",
  );
  const [text, setText] = useState(value?.value_text || "");
  const [unit, setUnit] = useState(value?.unit || units[kind][0]);
  const [source, setSource] = useState(value?.source || "manual");
  const [referenceRange, setReferenceRange] = useState(
    value?.reference_range || "",
  );
  const [observed, setObserved] = useState(localDate(value?.observed_at));
  const [note, setNote] = useState(value?.note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(crypto.randomUUID());
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await service.mutate(
        household,
        profile.id,
        request.current,
        "observation_save",
        {
          id: value?.id,
          version: value?.version,
          kind,
          value_primary: primary,
          value_secondary: kind === "blood_pressure" ? secondary : "",
          value_text: text,
          unit,
          source,
          reference_range: referenceRange,
          observed_at: new Date(observed).toISOString(),
          note,
        },
      );
      done();
    } catch (c) {
      setError(healthError(c));
    } finally {
      setBusy(false);
    }
  }
  const narrative = kind === "symptom" || kind === "menstrual_cycle";
  return (
    <DialogShell
      title={value ? "Edit health entry" : "Add health entry"}
      close={close}
      submit={submit}
      busy={busy}
      error={error}
    >
      <div className="health-form-grid">
        <label>
          Type
          <select
            value={kind}
            onChange={(e) => {
              const next = e.target.value as HealthObservationKind;
              setKind(next);
              setUnit(units[next][0]);
            }}
          >
            {Object.entries(healthObservationLabels).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Observed
          <input
            type="datetime-local"
            value={observed}
            max={localDate()}
            onChange={(e) => setObserved(e.target.value)}
            required
          />
        </label>
        {narrative ? (
          <label className="health-form-wide">
            What did you observe?
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
            />
          </label>
        ) : (
          <>
            {kind === "height" && unit === "in" ? (
              <HealthHeightFields value={primary} onChange={setPrimary} />
            ) : (
              <label>
                {kind === "blood_pressure" ? "Systolic" : "Value"}
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                  required
                />
              </label>
            )}
            {kind === "blood_pressure" && (
              <label>
                Diastolic
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                  required
                />
              </label>
            )}
            <label>
              Unit
              <select
                value={unit}
                onChange={(e) => {
                  setUnit(e.target.value);
                  if (kind === "height") setPrimary("");
                }}
              >
                {units[kind].map((item) => (
                  <option key={item} value={item}>
                    {kind === "height" && item === "in" ? "ft & in" : item}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          Source
          <input
            value={source}
            maxLength={200}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Manual reading or report name"
            required
          />
        </label>
        <label>
          Reference range (optional)
          <input
            value={referenceRange}
            maxLength={200}
            onChange={(e) => setReferenceRange(e.target.value)}
            placeholder="Copy exactly from the source"
          />
        </label>
        <label className="health-form-wide">
          Notes
          <textarea
            value={note}
            maxLength={5000}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      <p className="health-dialog-intro">
        Nomarion records what you enter. It does not diagnose or interpret this
        result.
      </p>
    </DialogShell>
  );
}

function RecordForm({
  household,
  profile,
  service,
  value,
  close,
  done,
}: {
  household: string;
  profile: HealthProfile;
  service: HealthService;
  value?: HealthRecord;
  close: () => void;
  done: () => void;
}) {
  const [kind, setKind] = useState<HealthRecordKind>(
    value?.kind || "medication",
  );
  const [title, setTitle] = useState(value?.title || "");
  const [detail, setDetail] = useState(value?.detail || "");
  const [schedule, setSchedule] = useState(value?.schedule || "");
  const [status, setStatus] = useState(value?.status || "active");
  const [date, setDate] = useState(value?.occurred_on || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(crypto.randomUUID());
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await service.mutate(
        household,
        profile.id,
        request.current,
        "record_save",
        {
          id: value?.id,
          version: value?.version,
          kind,
          title,
          detail,
          schedule,
          status,
          occurred_on: date,
        },
      );
      done();
    } catch (c) {
      setError(healthError(c));
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogShell
      title={value ? "Edit health record" : "Add health record"}
      close={close}
      submit={submit}
      busy={busy}
      error={error}
    >
      <div className="health-form-grid">
        <label>
          Record type
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as HealthRecordKind)}
          >
            {Object.entries(healthRecordLabels).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as HealthRecord["status"])
            }
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="resolved">Resolved</option>
          </select>
        </label>
        <label className="health-form-wide">
          Name
          <input
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label>
          Relevant date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Schedule or frequency
          <input
            value={schedule}
            maxLength={500}
            onChange={(e) => setSchedule(e.target.value)}
            placeholder="For medications"
          />
        </label>
        <label className="health-form-wide">
          Details
          <textarea
            value={detail}
            maxLength={2000}
            onChange={(e) => setDetail(e.target.value)}
          />
        </label>
      </div>
    </DialogShell>
  );
}

function AppointmentForm({
  household,
  profile,
  service,
  value,
  close,
  done,
}: {
  household: string;
  profile: HealthProfile;
  service: HealthService;
  value?: HealthAppointment;
  close: () => void;
  done: () => void;
}) {
  const [title, setTitle] = useState(value?.title || "");
  const [clinician, setClinician] = useState(value?.clinician || "");
  const [facility, setFacility] = useState(value?.facility || "");
  const [starts, setStarts] = useState(localDate(value?.starts_at));
  const [status, setStatus] = useState(value?.status || "upcoming");
  const [reason, setReason] = useState(value?.reason || "");
  const [preparation, setPreparation] = useState(value?.preparation || "");
  const [visitNote, setVisitNote] = useState(value?.visit_note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(crypto.randomUUID());
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await service.mutate(
        household,
        profile.id,
        request.current,
        "appointment_save",
        {
          id: value?.id,
          version: value?.version,
          title,
          clinician,
          facility,
          starts_at: new Date(starts).toISOString(),
          timezone: profile.timezone,
          status,
          reason,
          preparation,
          visit_note: visitNote,
        },
      );
      done();
    } catch (c) {
      setError(healthError(c));
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogShell
      title={value ? "Edit appointment" : "Add appointment"}
      close={close}
      submit={submit}
      busy={busy}
      error={error}
    >
      <div className="health-form-grid">
        <label className="health-form-wide">
          Appointment
          <input
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label>
          Clinician
          <input
            value={clinician}
            maxLength={200}
            onChange={(e) => setClinician(e.target.value)}
          />
        </label>
        <label>
          Facility
          <input
            value={facility}
            maxLength={300}
            onChange={(e) => setFacility(e.target.value)}
          />
        </label>
        <label>
          Date and time
          <input
            type="datetime-local"
            value={starts}
            onChange={(e) => setStarts(e.target.value)}
            required
          />
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as HealthAppointment["status"])
            }
          >
            <option value="upcoming">Upcoming</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-show</option>
          </select>
        </label>
        <label className="health-form-wide">
          Reason
          <input
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label className="health-form-wide">
          Preparation notes
          <textarea
            value={preparation}
            maxLength={3000}
            onChange={(e) => setPreparation(e.target.value)}
          />
        </label>
        <label className="health-form-wide">
          Private visit notes
          <textarea
            value={visitNote}
            maxLength={5000}
            onChange={(e) => setVisitNote(e.target.value)}
          />
        </label>
      </div>
      <p className="health-dialog-intro">
        Reminders are not sent in this release. Appointment details remain
        inside your authorized Health profile.
      </p>
    </DialogShell>
  );
}
