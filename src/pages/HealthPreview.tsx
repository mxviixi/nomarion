import { useMemo } from "react";
import type {
  HealthAppointment,
  HealthData,
  HealthGrant,
  HealthObservation,
  HealthProfile,
  HealthRecord,
  HealthService,
} from "../lib/healthTypes";
import { HealthWorkspace } from "./HealthPage";
import "./health-preview.css";

const household = "health-preview-household";
const user = "alex";
const profileId = "alex-health-profile";

export function createHealthPreviewService(): HealthService {
  const profile: HealthProfile = {
    id: profileId,
    owner_id: user,
    display_name: "Alex Morgan",
    timezone: "America/Chicago",
    consent_version: "health-v1",
    guided_entry_seen_at: "2026-09-13T12:00:00Z",
    adult_attested_at: "2026-09-13T12:00:00Z",
    version: 1,
  };
  let grants: HealthGrant[] = [];
  let observations: HealthObservation[] = [
    {
      id: "preview-weight",
      profile_id: profileId,
      kind: "weight",
      value_primary: 156.4,
      value_secondary: null,
      value_text: "",
      unit: "lb",
      source: "Manual entry",
      reference_range: "",
      note: "",
      observed_at: "2026-09-12T12:00:00Z",
      version: 1,
    },
  ];
  let records: HealthRecord[] = [
    {
      id: "preview-medication",
      profile_id: profileId,
      kind: "medication",
      title: "Vitamin D3",
      detail: "1,000 IU",
      schedule: "Once daily",
      status: "active",
      occurred_on: null,
      ended_on: null,
      version: 1,
    },
    {
      id: "preview-allergy",
      profile_id: profileId,
      kind: "allergy",
      title: "Penicillin",
      detail: "Recorded by Alex",
      schedule: "",
      status: "active",
      occurred_on: null,
      ended_on: null,
      version: 1,
    },
  ];
  let appointments: HealthAppointment[] = [
    {
      id: "preview-appointment",
      profile_id: profileId,
      title: "Annual physical",
      clinician: "Dr. Priya Shah",
      facility: "Northside Family Clinic",
      starts_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      timezone: "America/Chicago",
      status: "upcoming",
      reason: "Annual check-in",
      preparation: "Bring medication list",
      visit_note: "",
      version: 1,
    },
  ];
  const snapshot = (): HealthData =>
    structuredClone({
      profiles: [profile],
      grants,
      observations,
      records,
      appointments,
    });
  const receipts = new Map<string, { id: string; version?: number }>();
  return {
    async load(requestedHousehold, selected) {
      if (requestedHousehold !== household) throw new Error("ACCESS_DENIED");
      if (selected && selected !== profileId) throw new Error("ACCESS_DENIED");
      const result = snapshot();
      return selected
        ? result
        : {
            ...result,
            grants: [],
            observations: [],
            records: [],
            appointments: [],
          };
    },
    async mutate(requestedHousehold, selected, request, operation, data) {
      if (requestedHousehold !== household || selected !== profileId)
        throw new Error("ACCESS_DENIED");
      const receipt = receipts.get(request);
      if (receipt) return receipt;
      const id = String(data.id || crypto.randomUUID());
      if (operation === "grant_set") {
        const grantee = String(data.grantee_id);
        const current = grants.find((item) => item.grantee_id === grantee);
        grants = [
          ...grants.filter((item) => item.grantee_id !== grantee),
          {
            id: current?.id || id,
            profile_id: profileId,
            household_id: household,
            grantee_id: grantee,
            permission: data.permission === "manage" ? "manage" : "view",
            granted_at: current?.granted_at || new Date().toISOString(),
            version: (current?.version || 0) + 1,
          },
        ];
      } else if (operation === "grant_revoke") {
        grants = grants.filter((item) => item.grantee_id !== data.grantee_id);
      } else if (operation === "observation_save") {
        const current = observations.find((item) => item.id === id);
        observations = [
          {
            ...(data as unknown as HealthObservation),
            id,
            profile_id: profileId,
            value_primary:
              data.value_primary === "" ? null : Number(data.value_primary),
            value_secondary:
              data.value_secondary === "" ? null : Number(data.value_secondary),
            version: (current?.version || 0) + 1,
          },
          ...observations.filter((item) => item.id !== id),
        ];
      } else if (operation === "record_save") {
        const current = records.find((item) => item.id === id);
        records = [
          {
            ...(data as unknown as HealthRecord),
            id,
            profile_id: profileId,
            version: (current?.version || 0) + 1,
          },
          ...records.filter((item) => item.id !== id),
        ];
      } else if (operation === "appointment_save") {
        const current = appointments.find((item) => item.id === id);
        appointments = [
          {
            ...(data as unknown as HealthAppointment),
            id,
            profile_id: profileId,
            version: (current?.version || 0) + 1,
          },
          ...appointments.filter((item) => item.id !== id),
        ];
      } else if (operation !== "guide_seen") {
        throw new Error("Unsupported fictional preview operation.");
      }
      const result = { id, version: 1 };
      receipts.set(request, result);
      return result;
    },
    async exportProfile(requestedHousehold, selected) {
      if (requestedHousehold !== household || selected !== profileId)
        throw new Error("ACCESS_DENIED");
      return snapshot() as unknown as Record<string, unknown>;
    },
    async deleteProfile() {
      throw new Error(
        "Profile deletion is unavailable in the fictional preview.",
      );
    },
  };
}

export function HealthPreview() {
  const service = useMemo(createHealthPreviewService, []);
  return (
    <div className="health-preview health-preview-production-parity">
      <aside className="health-preview-bar" aria-label="Preview status">
        <div>
          <strong>Fictional adult profile</strong>
          <span>
            Local preview · changes reset when you leave or reload · profile
            deletion disabled
          </span>
        </div>
      </aside>
      <HealthWorkspace
        household={household}
        householdName="Maple household"
        userId={user}
        members={[
          { id: user, name: "Alex Morgan" },
          { id: "sam", name: "Sam Morgan" },
        ]}
        service={service}
        basePath="/local/health"
      />
    </div>
  );
}
