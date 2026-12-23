import { formatHealthMeasurement } from "./healthMeasurement";
import type {
  HealthAppointment,
  HealthData,
  HealthObservationKind,
  HealthOperation,
  HealthRecord,
  HealthRecordKind,
} from "./healthTypes";
import { healthObservationLabels, healthRecordLabels } from "./healthTypes";

export const healthUnits: Record<HealthObservationKind, string[]> = {
  weight: ["lb", "kg"],
  height: ["in", "cm"],
  blood_pressure: ["mmHg"],
  heart_rate: ["bpm"],
  blood_oxygen: ["%"],
  temperature: ["F", "C"],
  blood_glucose: ["mg/dL", "mmol/L"],
  a1c: ["%"],
  cholesterol: ["mg/dL", "mmol/L"],
  sleep: ["minutes"],
  activity: ["steps", "minutes"],
  pain: ["score"],
  symptom: [""],
  menstrual_cycle: [""],
  custom: [""],
};
export const guideMeasurementOrder: {
  kind: HealthObservationKind;
  group: string;
}[] = [
  { kind: "height", group: "Body measurements" },
  { kind: "weight", group: "Body measurements" },
  { kind: "blood_pressure", group: "Vital readings" },
  { kind: "heart_rate", group: "Vital readings" },
  { kind: "blood_oxygen", group: "Vital readings" },
  { kind: "temperature", group: "Vital readings" },
  { kind: "sleep", group: "Daily measures" },
  { kind: "activity", group: "Daily measures" },
  { kind: "pain", group: "Daily measures" },
  { kind: "blood_glucose", group: "Lab results" },
  { kind: "a1c", group: "Lab results" },
  { kind: "cholesterol", group: "Lab results" },
  { kind: "symptom", group: "Optional notes" },
  { kind: "menstrual_cycle", group: "Optional notes" },
  { kind: "custom", group: "Other results" },
];

export function healthLocalDate(value = new Date().toISOString()) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export type GuideObservation = {
  key: string;
  kind: HealthObservationKind;
  primary: string;
  secondary: string;
  text: string;
  unit: string;
  observed: string;
  source: string;
  note: string;
  reference: string;
};
export type GuideRecord = Omit<
  HealthRecord,
  "id" | "profile_id" | "version"
> & {
  key: string;
  id?: string;
  version?: number;
};
export type GuideAppointment = Omit<
  HealthAppointment,
  "id" | "profile_id" | "version"
> & {
  key: string;
  id?: string;
  version?: number;
};
export type GuideChange = {
  request: string;
  operation: HealthOperation;
  data: Record<string, unknown>;
  label: string;
};
export const clinicalKinds: HealthRecordKind[] = [
  "medication",
  "allergy",
  "condition",
  "immunization",
  "blood_type",
];
export const supportKinds: HealthRecordKind[] = [
  "care_team",
  "insurance",
  "emergency_contact",
];
export function newGuideObservation(
  kind: HealthObservationKind = "weight",
): GuideObservation {
  return {
    key: crypto.randomUUID(),
    kind,
    primary: "",
    secondary: "",
    text: "",
    unit: healthUnits[kind][0],
    observed: healthLocalDate(),
    source: "manual",
    note: "",
    reference: "",
  };
}
export function newGuideRecord(kind: HealthRecordKind): GuideRecord {
  return {
    key: crypto.randomUUID(),
    kind,
    title: "",
    detail: "",
    schedule: "",
    status: "active",
    occurred_on: null,
    ended_on: null,
  };
}
export function newGuideAppointment(timezone: string): GuideAppointment {
  return {
    key: crypto.randomUUID(),
    title: "",
    clinician: "",
    facility: "",
    starts_at: "",
    timezone,
    status: "upcoming",
    reason: "",
    preparation: "",
    visit_note: "",
  };
}

export function buildGuideChanges(
  original: HealthData,
  observations: GuideObservation[],
  records: GuideRecord[],
  appointments: GuideAppointment[],
): GuideChange[] {
  const changes: GuideChange[] = [];
  function add(
    operation: HealthOperation,
    data: Record<string, unknown>,
    label: string,
  ) {
    changes.push({ request: crypto.randomUUID(), operation, data, label });
  }
  for (const row of observations) {
    add(
      "observation_save",
      {
        kind: row.kind,
        value_primary: row.primary,
        value_secondary: row.kind === "blood_pressure" ? row.secondary : "",
        value_text: row.text,
        unit: row.unit,
        source: row.source,
        reference_range: row.reference,
        note: row.note,
        observed_at: new Date(row.observed).toISOString(),
      },
      `${healthObservationLabels[row.kind]}: ${formatHealthMeasurement(row.kind, row.primary, row.kind === "blood_pressure" ? row.secondary : "", row.text, row.unit)} · ${new Date(row.observed).toLocaleString()}`,
    );
  }
  for (const { key: _key, ...row } of records) {
    const before = original.records.find((item) => item.id === row.id);
    const fields = [
      "kind",
      "title",
      "detail",
      "schedule",
      "status",
      "occurred_on",
      "ended_on",
    ] as const;
    if (!before || fields.some((field) => row[field] !== before[field])) {
      add(
        "record_save",
        {
          id: row.id,
          version: row.version,
          ...Object.fromEntries(fields.map((field) => [field, row[field]])),
        },
        `${before ? "Update" : "Add"} ${healthRecordLabels[row.kind].toLowerCase()}: ${row.title} · ${row.status}`,
      );
    }
  }
  for (const { key: _key, ...row } of appointments) {
    const before = original.appointments.find((item) => item.id === row.id);
    const fields = [
      "title",
      "clinician",
      "facility",
      "starts_at",
      "timezone",
      "status",
      "reason",
      "preparation",
      "visit_note",
    ] as const;
    if (!before || fields.some((field) => row[field] !== before[field])) {
      add(
        "appointment_save",
        {
          id: row.id,
          version: row.version,
          ...Object.fromEntries(fields.map((field) => [field, row[field]])),
        },
        `${before ? "Update" : "Add"} appointment: ${row.title} · ${new Date(row.starts_at).toLocaleString()} · ${row.status}`,
      );
    }
  }
  return changes;
}
