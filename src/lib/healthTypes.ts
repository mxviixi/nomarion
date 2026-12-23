export type HealthProfile = {
  id: string;
  owner_id: string;
  display_name: string;
  timezone: string;
  consent_version: string;
  guided_entry_seen_at?: string | null;
  adult_attested_at: string;
  version: number;
};

export type HealthGrant = {
  id: string;
  profile_id: string;
  household_id: string;
  grantee_id: string;
  permission: "view" | "manage";
  granted_at: string;
  version: number;
};

export type HealthObservationKind =
  | "weight"
  | "height"
  | "blood_pressure"
  | "heart_rate"
  | "blood_oxygen"
  | "temperature"
  | "blood_glucose"
  | "a1c"
  | "cholesterol"
  | "sleep"
  | "activity"
  | "pain"
  | "symptom"
  | "menstrual_cycle"
  | "custom";

export type HealthObservation = {
  id: string;
  profile_id: string;
  kind: HealthObservationKind;
  value_primary: number | null;
  value_secondary: number | null;
  value_text: string;
  unit: string;
  source: string;
  reference_range: string;
  note: string;
  observed_at: string;
  version: number;
};

export type HealthRecordKind =
  | "medication"
  | "allergy"
  | "condition"
  | "immunization"
  | "care_team"
  | "blood_type"
  | "insurance"
  | "emergency_contact";

export type HealthRecord = {
  id: string;
  profile_id: string;
  kind: HealthRecordKind;
  title: string;
  detail: string;
  schedule: string;
  status: "active" | "inactive" | "resolved";
  occurred_on: string | null;
  ended_on: string | null;
  version: number;
};

export type HealthAppointment = {
  id: string;
  profile_id: string;
  title: string;
  clinician: string;
  facility: string;
  starts_at: string;
  timezone: string;
  status: "upcoming" | "completed" | "cancelled" | "no_show";
  reason: string;
  preparation: string;
  visit_note: string;
  version: number;
};

export type HealthData = {
  profiles: HealthProfile[];
  grants: HealthGrant[];
  observations: HealthObservation[];
  records: HealthRecord[];
  appointments: HealthAppointment[];
};

export type HealthOperation =
  | "profile_create"
  | "profile_update"
  | "guide_seen"
  | "grant_set"
  | "grant_revoke"
  | "observation_save"
  | "record_save"
  | "appointment_save";

export type HealthService = {
  load: (household: string, profile?: string | null) => Promise<HealthData>;
  mutate: (
    household: string,
    profile: string | null,
    request: string,
    operation: HealthOperation,
    data: Record<string, unknown>,
  ) => Promise<{ id: string; version?: number }>;
  exportProfile: (
    household: string,
    profile: string,
  ) => Promise<Record<string, unknown>>;
  deleteProfile: (
    household: string,
    profile: string,
    confirmation: string,
  ) => Promise<void>;
};

export const healthObservationLabels: Record<HealthObservationKind, string> = {
  weight: "Weight",
  height: "Height",
  blood_pressure: "Blood pressure",
  heart_rate: "Resting heart rate",
  blood_oxygen: "Blood oxygen",
  temperature: "Body temperature",
  blood_glucose: "Blood glucose",
  a1c: "A1C",
  cholesterol: "Cholesterol",
  sleep: "Sleep",
  activity: "Activity",
  pain: "Pain",
  symptom: "Symptom",
  menstrual_cycle: "Menstrual cycle",
  custom: "Custom result",
};

export const healthRecordLabels: Record<HealthRecordKind, string> = {
  medication: "Medication",
  allergy: "Allergy",
  condition: "Condition",
  immunization: "Immunization",
  care_team: "Care team",
  blood_type: "Blood type",
  insurance: "Insurance summary",
  emergency_contact: "Emergency contact",
};
