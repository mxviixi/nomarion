import { useEffect, useState, type FormEvent } from "react";
import {
  ChevronRight,
  LifeBuoy,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useLocalDemo } from "../lib/localDemo";
import { type ThemePreference, useTheme } from "../lib/theme";

const appearance: Array<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function LocalSettings() {
  const {
    accountName,
    failNextHomeMutation,
    householdMode,
    householdName,
    lowStimulation,
    planning,
    reset,
    setDailyCapacity,
    setLowStimulation,
    simulateAgendaFailure,
    simulateAccountSwitch,
    simulateHouseholdSwitch,
  } = useLocalDemo();
  const { preference, setPreference } = useTheme();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetNotice, setResetNotice] = useState("");
  const [capacityNotice, setCapacityNotice] = useState("");
  const [maxItems, setMaxItems] = useState(planning.capacity.maxItems ?? 3);
  const [maxMinutes, setMaxMinutes] = useState(
    planning.capacity.maxMinutes ?? 90,
  );

  useEffect(() => {
    setMaxItems(planning.capacity.maxItems ?? 3);
    setMaxMinutes(planning.capacity.maxMinutes ?? 90);
  }, [planning.capacity]);

  function saveCapacity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDailyCapacity({ maxItems, maxMinutes });
    setCapacityNotice("Daily capacity saved.");
  }

  return (
    <main className="local-demo-page local-settings">
      <header className="local-demo-section-heading">
        <p className="eyebrow">YOUR ACCOUNT</p>
        <h1>You</h1>
        <p>Your profile, preferences and help.</p>
      </header>

      <section className="local-demo-panel" aria-labelledby="household-title">
        <p className="local-settings-label" id="household-title">
          HOUSEHOLD
        </p>
        <strong>{householdName}</strong>
        <p className="muted">
          {householdMode === "shared"
            ? `You’re viewing shared fictional information as ${accountName}.`
            : "This fictional household currently has one person."}
        </p>
      </section>

      <section className="local-demo-panel" aria-labelledby="appearance-title">
        <h2 id="appearance-title">Appearance</h2>
        <div
          className="local-settings-segmented"
          role="group"
          aria-label="Appearance"
        >
          {appearance.map((item) => (
            <button
              key={item.value}
              type="button"
              className={preference === item.value ? "active" : undefined}
              aria-pressed={preference === item.value}
              onClick={() => setPreference(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="local-low-stimulation">
          <input
            type="checkbox"
            role="switch"
            checked={lowStimulation}
            onChange={(event) => setLowStimulation(event.target.checked)}
          />
          <span>
            <strong>Low-stimulation view</strong>
            <small>
              Reduces decorative motion and spacing while keeping every status
              and action available.
            </small>
          </span>
        </label>
      </section>

      <section className="local-demo-panel" aria-labelledby="capacity-title">
        <h2 id="capacity-title">Daily capacity</h2>
        <p className="muted">
          Keep Today realistic. Extra items remain saved under Later.
        </p>
        <form className="local-capacity-form" onSubmit={saveCapacity}>
          <label>
            Focus items
            <input
              type="number"
              min="1"
              max="12"
              value={maxItems}
              onChange={(event) => setMaxItems(event.target.valueAsNumber)}
              required
            />
          </label>
          <label>
            Planned minutes
            <input
              type="number"
              min="15"
              max="480"
              step="5"
              value={maxMinutes}
              onChange={(event) => setMaxMinutes(event.target.valueAsNumber)}
              required
            />
          </label>
          <button type="submit">Save capacity</button>
        </form>
        {capacityNotice ? <p role="status">{capacityNotice}</p> : null}
      </section>

      <section
        className="local-demo-panel local-settings-links"
        aria-labelledby="help-title"
      >
        <h2 id="help-title">Privacy &amp; help</h2>
        <Link to="/local/settings/privacy">
          <ShieldCheck aria-hidden="true" />
          <span>Privacy notice</span>
          <ChevronRight aria-hidden="true" />
        </Link>
        <Link to="/local/settings/support">
          <LifeBuoy aria-hidden="true" />
          <span>Support</span>
          <ChevronRight aria-hidden="true" />
        </Link>
        <Link to="/local/settings/delete-account">
          <Trash2 aria-hidden="true" />
          <span>Account deletion help</span>
          <ChevronRight aria-hidden="true" />
        </Link>
      </section>

      <section
        className="local-demo-panel local-settings-reset"
        aria-labelledby="reset-title"
      >
        <h2 id="reset-title">Fictional demo data</h2>
        <p>
          Restore Home, Notes, Travel and local planning to the original sample
          household.
        </p>
        {confirmingReset ? (
          <div role="group" aria-label="Confirm reset">
            <button
              type="button"
              className="danger"
              onClick={() => {
                reset();
                setConfirmingReset(false);
                setResetNotice("Demo data reset.");
              }}
            >
              Reset now
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmingReset(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="secondary"
            onClick={() => setConfirmingReset(true)}
          >
            <RotateCcw aria-hidden="true" /> Reset demo
          </button>
        )}
        {resetNotice && <p role="status">{resetNotice}</p>}
        <details className="local-resilience-controls">
          <summary>Local resilience review</summary>
          <p className="muted">
            Fictional test control. It never changes connected or production
            data.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={failNextHomeMutation}
          >
            Fail next Home save once
          </button>
          <button
            type="button"
            className="secondary"
            onClick={simulateAccountSwitch}
          >
            Switch fictional account while loading
          </button>
          <button
            type="button"
            className="secondary"
            onClick={simulateHouseholdSwitch}
          >
            Switch fictional household while loading
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => simulateAgendaFailure("travel")}
          >
            Omit Travel from Today once
          </button>
        </details>
      </section>
    </main>
  );
}
