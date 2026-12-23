import { GuideMeasurements } from "./HealthGuideMeasurements";
import { GuideRecords, GuideAppointments } from "./HealthGuideFields";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { healthError } from "../lib/health";
import type {
  HealthData,
  HealthProfile,
  HealthService,
} from "../lib/healthTypes";
import {
  buildGuideChanges,
  clinicalKinds,
  supportKinds,
  newGuideRecord,
  newGuideObservation,
  guideMeasurementOrder,
  healthUnits,
  type GuideObservation,
  type GuideRecord,
  type GuideAppointment,
  type GuideChange,
} from "../lib/healthGuide";

const steps = [
  "Measurements",
  "Health records",
  "Care & support",
  "Appointments",
  "Review",
];

export function HealthGuide({
  household,
  profile,
  data,
  service,
  owner,
  done,
  accessLost,
}: {
  household: string;
  profile: HealthProfile;
  data: HealthData;
  service: HealthService;
  owner: boolean;
  done: (message: string) => void;
  accessLost: () => void;
}) {
  // The snapshot and all drafts live only in this component, never browser storage.
  const [original] = useState(data);
  const [step, setStep] = useState(0);
  const [observations, setObservations] = useState<GuideObservation[]>([]);
  const [measurementIndex, setMeasurementIndex] = useState(0);
  const [returnToMeasurements, setReturnToMeasurements] = useState(false);
  const [measurementDrafts, setMeasurementDrafts] = useState(() =>
    guideMeasurementOrder.map(({ kind }) => {
      const draft = newGuideObservation(kind);
      const previous = data.observations.find((item) => item.kind === kind);
      if (previous && healthUnits[kind].includes(previous.unit))
        draft.unit = previous.unit;
      return draft;
    }),
  );
  const measurementActive =
    step === 0 && measurementIndex < guideMeasurementOrder.length;
  function nextMeasurement(include: boolean) {
    const draft = measurementDrafts[measurementIndex];
    setObservations((rows) => {
      const remaining = rows.filter((row) => row.kind !== draft.kind);
      return include ? [...remaining, { ...draft }] : remaining;
    });
    setMeasurementIndex(
      returnToMeasurements
        ? guideMeasurementOrder.length
        : measurementIndex + 1,
    );
    setReturnToMeasurements(false);
  }
  const [records, setRecords] = useState<GuideRecord[]>(() =>
    data.records.map(({ profile_id: _profile, ...row }) => ({
      ...row,
      key: row.id,
    })),
  );
  const [appointments, setAppointments] = useState<GuideAppointment[]>(() =>
    data.appointments.map(({ profile_id: _profile, ...row }) => ({
      ...row,
      key: row.id,
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(0);
  const [locked, setLocked] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const plan = useRef<GuideChange[] | null>(null);
  const next = useRef(0);
  const seenRequest = useRef(crypto.randomUUID());
  const alive = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const changes = useMemo(() => {
    // Review is only reached after each section passes native form validation.
    if (step !== 4) return [];
    return buildGuideChanges(original, observations, records, appointments);
  }, [step, original, observations, records, appointments]);
  const dirty =
    observations.length > 0 ||
    measurementDrafts.some(
      (row) =>
        row.primary || row.secondary || row.text || row.note || row.reference,
    ) ||
    JSON.stringify(records) !==
      JSON.stringify(
        original.records.map(({ profile_id: _p, ...row }) => ({
          ...row,
          key: row.id,
        })),
      ) ||
    JSON.stringify(appointments) !==
      JSON.stringify(
        original.appointments.map(({ profile_id: _p, ...row }) => ({
          ...row,
          key: row.id,
        })),
      );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    if (dirty || busy) window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  async function rememberVisit() {
    if (owner && !profile.guided_entry_seen_at) {
      await service.mutate(
        household,
        profile.id,
        seenRequest.current,
        "guide_seen",
        {},
      );
    }
  }
  function failed(cause: unknown) {
    if (!alive.current) return;
    if (
      cause &&
      typeof cause === "object" &&
      "message" in cause &&
      String(cause.message).includes("ACCESS_DENIED")
    ) {
      accessLost();
      return;
    }
    setError(healthError(cause));
  }
  async function leave() {
    setBusy(true);
    setError("");
    try {
      await rememberVisit();
      if (alive.current)
        done(
          locked
            ? "Guided update closed. Any entries already saved remain; unsaved drafts were discarded."
            : "You can launch Guided update whenever you are ready.",
        );
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setLocked(true);
    plan.current ??= changes;
    try {
      while (next.current < plan.current.length) {
        const item = plan.current[next.current];
        await service.mutate(
          household,
          profile.id,
          item.request,
          item.operation,
          item.data,
        );
        if (!alive.current) return;
        next.current += 1;
        setSaved(next.current);
      }
      await rememberVisit();
      if (alive.current)
        done(
          plan.current.length
            ? `Guided update complete. ${plan.current.length} ${plan.current.length === 1 ? "entry" : "entries"} saved.`
            : "Guided review complete. Your records are unchanged.",
        );
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const updateRecord = (key: string, patch: Partial<GuideRecord>) =>
    setRecords((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );

  return (
    <section
      className="health-card health-guide"
      aria-label="Guided health update"
    >
      <header>
        <div>
          <p className="eyebrow">{profile.display_name} · GUIDED UPDATE</p>
          <h2 ref={heading} tabIndex={-1}>
            {steps[step]}
          </h2>
        </div>
        <span className="health-guide-progress">
          Step {step + 1} of {steps.length}
        </span>
      </header>
      <ol className="health-guide-steps" aria-label="Guide progress">
        {steps.map((label, index) => (
          <li key={label} aria-current={step === index ? "step" : undefined}>
            <span>{index < step ? <Check size={14} /> : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <p className="health-muted">
        All sections are optional. Save after review; leaving discards unsaved
        changes.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (measurementActive) nextMeasurement(true);
          else if (step < 4) setStep(step + 1);
          else void save();
        }}
      >
        <fieldset disabled={busy || locked} className="health-guide-fields">
          {step === 0 && (
            <GuideMeasurements
              original={original}
              observations={observations}
              drafts={measurementDrafts}
              index={measurementIndex}
              update={(patch) =>
                setMeasurementDrafts((rows) =>
                  rows.map((row, index) =>
                    index === measurementIndex ? { ...row, ...patch } : row,
                  ),
                )
              }
              revisit={(index) => {
                setReturnToMeasurements(true);
                setMeasurementIndex(index);
              }}
            />
          )}
          {(step === 1 || step === 2) && (
            <GuideRecords
              kinds={step === 1 ? clinicalKinds : supportKinds}
              records={records}
              update={updateRecord}
              add={(kind) => setRecords([...records, newGuideRecord(kind)])}
              remove={(key) =>
                setRecords(records.filter((row) => row.key !== key))
              }
            />
          )}
          {step === 3 && (
            <GuideAppointments
              profile={profile}
              appointments={appointments}
              setAppointments={setAppointments}
            />
          )}
          {step === 4 && (
            <>
              <h3>
                {changes.length
                  ? `${changes.length} ${changes.length === 1 ? "change" : "changes"} ready to save`
                  : "All reviewed"}
              </h3>
              <p>
                {changes.length
                  ? "Only these changes will be saved. Use Back to edit."
                  : "No changes to save. Finish or go back to add information."}
              </p>
              <ul className="health-guide-review">
                {changes.map((change, index) => (
                  <li key={change.request}>
                    {change.label}
                    {locked && index < saved && <strong> · Saved</strong>}
                  </li>
                ))}
              </ul>
              <p className="health-muted">
                Entries save individually. If interrupted, keep this guide open
                and retry.
              </p>
            </>
          )}
        </fieldset>
        {error && (
          <div className="error" role="alert">
            {error}
            {locked && (
              <p>
                {saved} of {plan.current?.length || 0} entries confirmed saved.
                Retry uses the same request for the interrupted entry. To
                resolve a record changed elsewhere, exit and reopen the guide to
                load the latest records.
              </p>
            )}
          </div>
        )}
        {busy && (
          <p role="status">
            {locked
              ? `Saving… ${saved} of ${plan.current?.length || 0} entries saved.`
              : "Closing guide…"}
          </p>
        )}
        {confirmExit && (
          <div className="health-guide-exit" role="alert">
            <p>
              {dirty
                ? "Leave the guide? Unsaved changes will be discarded. Entries already saved will remain."
                : "Finish later? You can reopen Guided update from the overview."}
            </p>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setConfirmExit(false)}
            >
              Keep editing
            </button>
            <button type="button" disabled={busy} onClick={() => void leave()}>
              Leave guide
            </button>
          </div>
        )}
        {measurementActive && (
          <button
            className="health-text-button health-skip-measurements"
            type="button"
            disabled={busy}
            onClick={() => {
              const kind = measurementDrafts[measurementIndex].kind;
              setObservations((rows) =>
                rows.filter((row) => row.kind !== kind),
              );
              setMeasurementIndex(guideMeasurementOrder.length);
              setReturnToMeasurements(false);
            }}
          >
            Skip remaining measurements
          </button>
        )}
        <footer
          className={`health-guide-actions${measurementActive ? " health-measurement-actions" : ""}`}
        >
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => setConfirmExit(true)}
          >
            Finish later
          </button>
          <div>
            {(step > 0 || measurementIndex > 0) && (
              <button
                className="secondary"
                type="button"
                disabled={busy || locked}
                onClick={() => {
                  setError("");
                  if (step === 0) {
                    setReturnToMeasurements(false);
                    setMeasurementIndex(measurementIndex - 1);
                  } else setStep(step - 1);
                }}
              >
                <ArrowLeft size={16} /> Back
              </button>
            )}
            {measurementActive && (
              <button
                className="secondary health-skip-reading"
                type="button"
                disabled={busy}
                onClick={() => nextMeasurement(false)}
              >
                Skip for now
              </button>
            )}
            <button type="submit" disabled={busy}>
              {measurementActive ? (
                returnToMeasurements ? (
                  "Add & return"
                ) : (
                  "Add & next"
                )
              ) : step < 4 ? (
                <>
                  Continue <ArrowRight size={16} />
                </>
              ) : locked ? (
                "Retry save"
              ) : changes.length ? (
                "Save all changes"
              ) : (
                "Finish review"
              )}
            </button>
          </div>
        </footer>
      </form>
    </section>
  );
}
