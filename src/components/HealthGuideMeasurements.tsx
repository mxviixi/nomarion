import { HealthHeightFields } from "./HealthHeightFields";
import { formatHealthMeasurement } from "../lib/healthMeasurement";
import { useEffect, useRef } from "react";
import { Check, Plus } from "lucide-react";
import type { HealthData } from "../lib/healthTypes";
import { healthObservationLabels } from "../lib/healthTypes";
import {
  guideMeasurementOrder,
  healthLocalDate,
  healthUnits,
  type GuideObservation,
} from "../lib/healthGuide";

export function GuideMeasurements({
  original,
  observations,
  drafts,
  index,
  update,
  revisit,
}: {
  original: HealthData;
  observations: GuideObservation[];
  drafts: GuideObservation[];
  index: number;
  update: (patch: Partial<GuideObservation>) => void;
  revisit: (index: number) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [index]);
  const entry = guideMeasurementOrder[index];
  if (!entry) {
    const entries = guideMeasurementOrder.map(({ kind }, position) => {
      const included = observations.find((row) => row.kind === kind);
      const draft = drafts[position];
      return {
        included,
        element: (
          <li key={kind}>
            <div>
              <strong>{healthObservationLabels[kind]}</strong>
              <small>
                {included
                  ? `${formatHealthMeasurement(kind, included.primary, included.secondary, included.text, included.unit)} · Added`
                  : draft.primary || draft.secondary || draft.text
                    ? "Draft kept · not included"
                    : "Skipped · add later"}
              </small>
            </div>
            <button
              className="secondary"
              type="button"
              aria-label={`${included ? "Edit" : "Add"} ${healthObservationLabels[kind]}`}
              onClick={() => revisit(position)}
            >
              {included ? <Check size={16} /> : <Plus size={16} />}
              {included ? "Edit" : "Add"}
            </button>
          </li>
        ),
      };
    });
    const skipped = entries.filter((item) => !item.included);
    return (
      <>
        <h3 ref={heading} tabIndex={-1}>
          Measurements ready for review
        </h3>
        <p>
          {observations.length} added. You can add skipped measurements now or
          in a future guided update.
        </p>
        {observations.length > 0 && (
          <ul className="health-measurement-summary">
            {entries
              .filter((item) => item.included)
              .map((item) => item.element)}
          </ul>
        )}
        {skipped.length > 0 && (
          <details className="inline-help">
            <summary>Add skipped measurements ({skipped.length})</summary>
            <ul className="health-measurement-summary">
              {skipped.map((item) => item.element)}
            </ul>
          </details>
        )}
      </>
    );
  }
  const row = drafts[index];
  const previous = original.observations.find((item) => item.kind === row.kind);
  const narrative = row.kind === "symptom" || row.kind === "menstrual_cycle";
  const units = healthUnits[row.kind];
  return (
    <div className="health-measurement-prompt" key={row.kind}>
      <p className="health-muted">
        {entry.group} · Measurement {index + 1} of{" "}
        {guideMeasurementOrder.length}
      </p>
      <h3 ref={heading} tabIndex={-1}>
        {healthObservationLabels[row.kind]}
      </h3>
      {previous ? (
        <p className="health-measurement-previous">
          Last recorded:{" "}
          {formatHealthMeasurement(
            previous.kind,
            previous.value_primary,
            previous.value_secondary,
            previous.value_text,
            previous.unit,
          )}{" "}
          · {new Date(previous.observed_at).toLocaleDateString()}
        </p>
      ) : (
        <p className="health-muted">
          No previous reading. Skip if you don’t have one.
        </p>
      )}
      <div className="health-form-grid">
        {narrative ? (
          <label className="health-form-wide">
            What did you observe?
            <textarea
              required
              maxLength={1000}
              value={row.text}
              ref={(element) =>
                element?.setCustomValidity(
                  row.text && !row.text.trim()
                    ? "Enter an observation or skip for now."
                    : "",
                )
              }
              onChange={(event) => {
                event.target.setCustomValidity(
                  event.target.value.trim()
                    ? ""
                    : "Enter an observation or skip for now.",
                );
                update({ text: event.target.value });
              }}
            />
          </label>
        ) : (
          <>
            {row.kind === "height" && row.unit === "in" ? (
              <HealthHeightFields
                value={row.primary}
                onChange={(primary) => update({ primary })}
              />
            ) : (
              <label>
                {row.kind === "blood_pressure"
                  ? "Systolic"
                  : healthObservationLabels[row.kind]}
                {units.length === 1 && units[0] ? ` (${units[0]})` : ""}
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={row.primary}
                  onChange={(event) => update({ primary: event.target.value })}
                />
              </label>
            )}
            {row.kind === "blood_pressure" && (
              <label>
                Diastolic (mmHg)
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={row.secondary}
                  onChange={(event) =>
                    update({ secondary: event.target.value })
                  }
                />
              </label>
            )}
            {units.length > 1 && (
              <label>
                Unit
                <select
                  value={row.unit}
                  onChange={(event) =>
                    update({
                      unit: event.target.value,
                      ...(row.kind === "height" ? { primary: "" } : {}),
                    })
                  }
                >
                  {units.map((unit) => (
                    <option key={unit} value={unit}>
                      {row.kind === "height" && unit === "in"
                        ? "ft & in"
                        : unit}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label className="health-form-wide">
          Observed
          <input
            required
            type="datetime-local"
            max={healthLocalDate()}
            value={row.observed}
            onChange={(event) => update({ observed: event.target.value })}
          />
        </label>
      </div>
      <details className="inline-help">
        <summary>Source & notes (optional)</summary>
        <div className="health-form-grid">
          <label>
            Source
            <input
              maxLength={200}
              value={row.source}
              onChange={(event) => update({ source: event.target.value })}
            />
          </label>
          <label>
            Reference range
            <input
              maxLength={200}
              value={row.reference}
              onChange={(event) => update({ reference: event.target.value })}
            />
          </label>
          <label className="health-form-wide">
            Notes
            <textarea
              maxLength={5000}
              value={row.note}
              onChange={(event) => update({ note: event.target.value })}
            />
          </label>
        </div>
      </details>
    </div>
  );
}
