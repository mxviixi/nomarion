import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Plane, Plus, MapPin } from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import { TravelEditor, type TravelMember } from "../components/TravelEditor";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import { useOptionalLocalDemo } from "../lib/localDemo";
import { createTravelPreview } from "../lib/travelPreview";
import {
  activeTrips,
  newTrip,
  nextTravelItem,
  todayItinerary,
  travelDate,
  travelError,
  travelService,
  tripStatus,
  type Trip,
  type TravelItem,
  type TravelService,
} from "../lib/travel";

export function TravelPage() {
  const { current, members, loading, error } = useHouseholds();
  const { user } = useAuth();
  if (loading)
    return (
      <main className="travel-page">
        <p role="status">Opening Travel…</p>
      </main>
    );
  if (!current || !user || error)
    return (
      <main className="travel-page">
        <p role="alert">{error || "Choose a household to open Travel."}</p>
      </main>
    );
  return (
    <TravelWorkspace
      key={`${current.id}:${user.id}`}
      household={current.id}
      user={user.id}
      members={members.map((m) => ({
        id: m.user_id,
        name: m.profile?.display_name || "Household member",
      }))}
      service={travelService}
    />
  );
}
export function TravelPreview() {
  const [fallback] = useState(createTravelPreview);
  const demo = useOptionalLocalDemo();
  const preview = demo?.travel ?? fallback;
  return (
    <>
      <details className="travel-preview">
        <summary>Fictional travel preview</summary>
        <span>Trips reset on reload.</span>
        <button className="secondary" onClick={() => preview.failNextSave()}>
          Fail next save
        </button>
        {!demo && <ThemeToggle compact />}
      </details>
      <TravelWorkspace
        household="preview"
        user="alex"
        members={[
          { id: "alex", name: "Alex (you)" },
          { id: "sam", name: "Sam" },
        ]}
        service={preview.service}
        lifePath={demo ? "/local/life" : "/"}
      />
    </>
  );
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}
function TripEntry({
  item,
  featured = false,
}: {
  item: TravelItem;
  featured?: boolean;
}) {
  return (
    <article className={featured ? "travel-next" : "travel-entry"}>
      {featured && (
        <p className="eyebrow">UP NEXT · {item.kind.toUpperCase()}</p>
      )}
      <div className="travel-entry-line">
        <span className="travel-time">{item.time || "Anytime"}</span>
        <div>
          <h3>{item.title}</h3>
          {item.details && (
            <details>
              <summary>
                {item.kind === "activity" ? "View details" : "Booking details"}
              </summary>
              <p className="travel-details">{item.details}</p>
            </details>
          )}
        </div>
      </div>
    </article>
  );
}
export function TravelWorkspace({
  household,
  user,
  members,
  service,
  lifePath = "/life",
}: {
  household: string;
  user: string;
  members: TravelMember[];
  service: TravelService;
  lifePath?: string;
}) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | "all" | null>(null);
  const [section, setSection] = useState("Today");
  const [editor, setEditor] = useState<Trip | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [now, setNow] = useState(() => new Date());
  const [history, setHistory] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const data = await service.list(household);
      if (mounted.current && generation.current === request) setTrips(data);
    } catch (e) {
      if (mounted.current && generation.current === request) {
        setTrips([]);
        setError(travelError(e));
      }
    } finally {
      if (mounted.current && generation.current === request) setLoading(false);
    }
  }, [household, service]);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, [load]);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, 30000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const active = activeTrips(trips, user, now);
  const trip =
    selected === "all"
      ? undefined
      : selected
        ? trips.find((t) => t.id === selected)
        : active[0];
  const status = trip ? tripStatus(trip, now) : null;
  const currentSection =
    section === "Today" && status !== "active" ? "Plan" : section;
  useEffect(() => {
    heading.current?.focus();
  }, [trip?.id, editor, loading]);
  async function save(value: Trip) {
    const saved = await service.save(value);
    if (!mounted.current) return;
    setTrips((previous) => [
      ...previous.filter((t) => t.id !== saved.id),
      saved,
    ]);
    setSelected(saved.archived ? "all" : saved.id);
    setError("");
    setNotice("Trip saved.");
  }
  async function checkPacking(id: string) {
    if (!trip || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await save({
        ...trip,
        packing: trip.packing.map((i) =>
          i.id === id ? { ...i, checked: !i.checked } : i,
        ),
      });
    } catch (e) {
      if (mounted.current) setError(travelError(e));
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function open(value: Trip) {
    setSelected(value.id);
    setSection(tripStatus(value, now) === "active" ? "Today" : "Plan");
    setNotice("");
  }
  const editable = trip?.owner_id === user;
  const next = trip ? nextTravelItem(trip, now) : undefined;
  const today = trip ? todayItinerary(trip, now) : [];
  const visibleTrips = trips
    .filter((t) =>
      history
        ? ["past", "archived"].includes(tripStatus(t, now))
        : !["past", "archived"].includes(tripStatus(t, now)),
    )
    .sort(
      (a, b) =>
        (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999") ||
        a.title.localeCompare(b.title),
    );
  return (
    <main className="travel-page">
      {editor ? (
        <TravelEditor
          key={editor.id}
          initial={editor}
          members={members}
          save={save}
          close={() => setEditor(null)}
        />
      ) : (
        <>
          <nav className="travel-top" aria-label="Travel navigation">
            <Link to={lifePath}>
              <ArrowLeft size={17} />
              Life
            </Link>
            {trip ? (
              <button
                className="secondary"
                onClick={() => {
                  setSelected("all");
                  setNotice("");
                }}
              >
                All trips
              </button>
            ) : (
              <button
                className="secondary"
                disabled={loading}
                onClick={() => void load()}
              >
                Reload trips
              </button>
            )}
          </nav>
          {loading ? (
            <p role="status">Loading your trips…</p>
          ) : (
            <>
              {error && (
                <div role="alert" className="travel-error">
                  <p>{error}</p>
                  <button className="secondary" onClick={() => void load()}>
                    Reload trips
                  </button>
                </div>
              )}
              <p className="travel-notice" role="status">
                {notice}
              </p>
              {trip ? (
                <>
                  <div className="travel-section-heading">
                    <div>
                      <p className="eyebrow">TRAVEL</p>
                      <h1 ref={heading} tabIndex={-1}>
                        {trip.title}
                      </h1>
                    </div>
                    {editable && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => {
                          setNotice("");
                          setEditor(trip);
                        }}
                      >
                        Edit trip
                      </button>
                    )}
                  </div>
                  <p>
                    {trip.start_date && trip.end_date
                      ? `${dateLabel(trip.start_date)} – ${dateLabel(trip.end_date)}`
                      : "Dates to decide"}
                  </p>
                  <p className="travel-hint">
                    {trip.shared ? "Shared with household" : "Private to you"} ·{" "}
                    {trip.participant_ids.length}{" "}
                    {trip.participant_ids.length === 1
                      ? "traveler"
                      : "travelers"}
                    {!editable && " · View only"}
                  </p>
                  {active.length > 1 && (
                    <label className="travel-picker">
                      Traveling now
                      <select
                        value={
                          active.some((t) => t.id === trip.id) ? trip.id : ""
                        }
                        onChange={(e) => {
                          const value = trips.find(
                            (t) => t.id === e.target.value,
                          );
                          if (value) open(value);
                        }}
                      >
                        <option value="" disabled>
                          Choose an active trip
                        </option>
                        {active.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="travel-tabs" aria-label="Trip sections">
                    {(status === "active"
                      ? ["Today", "Plan", "Essentials"]
                      : ["Plan", "Essentials"]
                    ).map((s) => (
                      <button
                        key={s}
                        aria-pressed={currentSection === s}
                        onClick={() => setSection(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <p className="travel-hint">
                    Times in {trip.timezone.replaceAll("_", " ")}
                  </p>
                  {currentSection === "Today" && (
                    <section aria-label="Today’s itinerary">
                      <h2>{dateLabel(travelDate(trip.timezone, now))}</h2>
                      {next && <TripEntry item={next} featured />}
                      <div className="travel-section-heading">
                        <h2>{next ? "The rest of today" : "Today’s plans"}</h2>
                      </div>
                      {today
                        .filter((i) => i.id !== next?.id)
                        .map((i) => (
                          <TripEntry key={i.id} item={i} />
                        ))}
                      {!today.length && (
                        <div className="travel-empty">
                          <MapPin />
                          <h3>A little room to explore</h3>
                          <p>
                            No plans for today. Your bookings and packing are in
                            Essentials.
                          </p>
                          {editable && (
                            <button onClick={() => setEditor(trip)}>
                              Add a plan
                            </button>
                          )}
                        </div>
                      )}
                      {today.length > 0 && !next && (
                        <p className="travel-hint">
                          No more timed plans ahead today.
                        </p>
                      )}
                    </section>
                  )}
                  {currentSection === "Plan" && (
                    <section aria-label="Full itinerary">
                      <h2>Full itinerary</h2>
                      {!trip.itinerary.length && (
                        <div className="travel-empty">
                          <p>
                            No plans yet. Add flights, stays and activities when
                            you’re ready.
                          </p>
                          {editable && (
                            <button onClick={() => setEditor(trip)}>
                              Add a plan
                            </button>
                          )}
                        </div>
                      )}
                      {[...new Set(trip.itinerary.map((i) => i.date))]
                        .sort()
                        .map((date) => (
                          <section className="travel-day" key={date}>
                            <h3>{dateLabel(date)}</h3>
                            {trip.itinerary
                              .filter((i) => i.date === date)
                              .sort((a, b) =>
                                (a.time || "99").localeCompare(b.time || "99"),
                              )
                              .map((i) => (
                                <TripEntry key={i.id} item={i} />
                              ))}
                          </section>
                        ))}
                    </section>
                  )}
                  {currentSection === "Essentials" && (
                    <section aria-label="Trip essentials">
                      <h2>Bookings</h2>
                      {trip.itinerary
                        .filter((i) => i.kind !== "activity")
                        .map((i) => (
                          <div key={i.id}>
                            <p className="travel-hint">{dateLabel(i.date)}</p>
                            <TripEntry item={i} />
                          </div>
                        ))}
                      {!trip.itinerary.some((i) => i.kind !== "activity") && (
                        <p>No bookings added yet.</p>
                      )}
                      <div className="travel-section-heading">
                        <h2>Packing & preparation</h2>
                        <span className="travel-hint">
                          {trip.packing.filter((i) => i.checked).length}/
                          {trip.packing.length}
                        </span>
                      </div>
                      {trip.packing.map((i) => (
                        <label className="travel-check" key={i.id}>
                          <input
                            type="checkbox"
                            checked={i.checked}
                            disabled={!editable || busy}
                            onChange={() => void checkPacking(i.id)}
                          />
                          <span>{i.title}</span>
                        </label>
                      ))}
                      {!trip.packing.length && (
                        <p>Your packing list is empty.</p>
                      )}
                      {editable && (
                        <button
                          className="secondary"
                          onClick={() => setEditor(trip)}
                        >
                          Edit essentials
                        </button>
                      )}
                    </section>
                  )}
                </>
              ) : (
                <>
                  <h1 ref={heading} tabIndex={-1}>
                    Travel
                  </h1>
                  <p>A little planning. More exploring.</p>
                  <button
                    className="travel-plan-button"
                    onClick={() => {
                      setNotice("");
                      setEditor(newTrip(household, user));
                    }}
                  >
                    <Plus size={18} />
                    Plan a trip
                  </button>
                  {active.length > 0 && (
                    <button
                      className="travel-return secondary"
                      onClick={() => open(active[0])}
                    >
                      Back to today’s trip <ArrowRight size={17} />
                    </button>
                  )}
                  <div className="travel-section-heading">
                    <h2>{history ? "Past & archived trips" : "Your trips"}</h2>
                    <button
                      className="secondary"
                      onClick={() => setHistory(!history)}
                    >
                      {history ? "Upcoming" : "Past trips"}
                    </button>
                  </div>
                  {!visibleTrips.length && !error && (
                    <div className="travel-empty">
                      <Plane />
                      <h2>
                        {history
                          ? "No past trips yet"
                          : "Where would you like to go?"}
                      </h2>
                      <p>
                        {history
                          ? "Finished and archived trips will be here."
                          : "Keep your itinerary, bookings and packing together. Start with a destination, even without dates."}
                      </p>
                    </div>
                  )}
                  <div className="travel-trip-grid">
                    {visibleTrips.map((t) => (
                      <button
                        className="travel-trip-card"
                        key={t.id}
                        onClick={() => open(t)}
                      >
                        <span className="eyebrow">
                          {
                            {
                              active: "TRAVELING NOW",
                              upcoming: "UPCOMING",
                              draft: "DRAFT",
                              past: "PAST",
                              archived: "ARCHIVED",
                            }[tripStatus(t, now)]
                          }
                        </span>
                        <strong>{t.title}</strong>
                        <span>
                          {t.start_date && t.end_date
                            ? `${dateLabel(t.start_date)} – ${dateLabel(t.end_date)}`
                            : "Dates to decide"}
                        </span>
                        <span>
                          {t.shared
                            ? "Shared with household"
                            : "Private to you"}
                        </span>
                        <ArrowRight size={18} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
