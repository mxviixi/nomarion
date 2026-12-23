import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { HealthWorkspace } from "./HealthPage";
import type {
  HealthData,
  HealthProfile,
  HealthService,
} from "../lib/healthTypes";

const alex: HealthProfile = {
  id: "alex-profile",
  owner_id: "alex",
  display_name: "Alex Morgan",
  timezone: "America/Chicago",
  consent_version: "health-v1",
  guided_entry_seen_at: "2026-09-13T12:00:00Z",
  adult_attested_at: "2026-09-13T12:00:00Z",
  version: 1,
};
const sam: HealthProfile = {
  ...alex,
  id: "sam-profile",
  owner_id: "sam",
  display_name: "Sam Morgan",
};
const empty = (profiles: HealthProfile[]): HealthData => ({
  profiles,
  grants: [],
  observations: [],
  records: [],
  appointments: [],
});
const alexData: HealthData = {
  ...empty([alex, sam]),
  observations: [
    {
      id: "alex-weight",
      profile_id: alex.id,
      kind: "weight",
      value_primary: 156.4,
      value_secondary: null,
      value_text: "",
      unit: "lb",
      source: "manual",
      reference_range: "",
      note: "",
      observed_at: "2026-09-12T12:00:00Z",
      version: 1,
    },
  ],
  records: [
    {
      id: "alex-med",
      profile_id: alex.id,
      kind: "medication",
      title: "Alex-only medication",
      detail: "10 mg",
      schedule: "daily",
      status: "active",
      occurred_on: null,
      ended_on: null,
      version: 1,
    },
  ],
};
const samData: HealthData = {
  ...empty([alex, sam]),
  grants: [
    {
      id: "grant",
      profile_id: sam.id,
      household_id: "house",
      grantee_id: "alex",
      permission: "view",
      granted_at: "2026-09-13T12:00:00Z",
      version: 1,
    },
  ],
  observations: [
    {
      id: "sam-temp",
      profile_id: sam.id,
      kind: "temperature",
      value_primary: 98.6,
      value_secondary: null,
      value_text: "",
      unit: "F",
      source: "manual",
      reference_range: "",
      note: "",
      observed_at: "2026-09-13T12:00:00Z",
      version: 1,
    },
  ],
};

function mount(
  service: HealthService,
  path = "/apps/health/overview",
  userId = "alex",
) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/apps/health/:section?"
          element={
            <HealthWorkspace
              household="house"
              householdName="Maple"
              userId={userId}
              members={[
                { id: "alex", name: "Alex Morgan" },
                { id: "sam", name: "Sam Morgan" },
              ]}
              service={service}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Health workspace", () => {
  it("opens the guide once for an owner and supports relaunch after dismissal", async () => {
    const profile = { ...alex, guided_entry_seen_at: null as string | null };
    const service: HealthService = {
      load: async () => empty([profile]),
      mutate: vi.fn(async () => {
        profile.guided_entry_seen_at = new Date().toISOString();
        return { id: profile.id };
      }),
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service);
    expect(
      await screen.findByRole("region", { name: "Guided health update" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finish later" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave guide" }));
    await screen.findByRole("button", { name: "Guided update" });
    expect(service.mutate).toHaveBeenCalledWith(
      "house",
      alex.id,
      expect.any(String),
      "guide_seen",
      {},
    );
    expect(screen.getAllByText("Alex Morgan")).toHaveLength(1);
    cleanup();
    mount(service);
    expect(
      await screen.findByRole("button", { name: "Guided update" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Guided health update" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guided update" }));
    expect(
      screen.getByRole("region", { name: "Guided health update" }),
    ).toBeInTheDocument();
  });

  it("keeps guide drafts through a background network failure and clears them when access ends", async () => {
    let failure = "";
    const service: HealthService = {
      load: async () => {
        if (failure) throw new Error(failure);
        return empty([{ ...alex, guided_entry_seen_at: null }]);
      },
      mutate: vi.fn(),
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service);
    await screen.findByLabelText("Feet");
    fireEvent.change(screen.getByLabelText("Feet"), {
      target: { value: "5" },
    });
    failure = "network error";
    fireEvent(window, new Event("online"));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Feet")).toHaveValue(5);
    failure = "ACCESS_DENIED";
    fireEvent(window, new Event("online"));
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Guided health update" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("clears one person's records before loading another profile", async () => {
    const service: HealthService = {
      load: vi.fn(async (_household, profile) =>
        profile === alex.id
          ? alexData
          : profile === sam.id
            ? samData
            : empty([alex, sam]),
      ),
      mutate: vi.fn(),
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service);
    expect(await screen.findByText("Alex-only medication")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Sam Morgan/ }));
    expect(screen.queryByText("Alex-only medication")).not.toBeInTheDocument();
    expect(
      await screen.findByText("Sam Morgan", { selector: "h2" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("156.4")).not.toBeInTheDocument();
  });

  it("keeps view-only sharing read-only", async () => {
    const service: HealthService = {
      load: async (_h, profile) => (profile ? samData : empty([sam])),
      mutate: vi.fn(),
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service);
    expect(
      (await screen.findAllByText("Shared with you")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Guided update" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add health entry/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add appointment/ }),
    ).not.toBeInTheDocument();
  });

  it("requires an adult self-attestation before creating a profile", async () => {
    const mutate = vi.fn(async () => ({ id: "new-profile" }));
    const service: HealthService = {
      load: async () => empty([]),
      mutate,
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service);
    const create = await screen.findByRole("button", {
      name: "Create my private profile",
    });
    expect(create).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm I am at least 18/));
    fireEvent.click(create);
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith(
        "house",
        null,
        expect.any(String),
        "profile_create",
        expect.objectContaining({
          adult_confirmed: true,
          consent_version: "health-v1",
        }),
      ),
    );
  });

  it("separates upcoming care from past and cancelled appointments", async () => {
    const now = Date.now();
    const data: HealthData = {
      ...alexData,
      appointments: [
        {
          id: "future",
          profile_id: alex.id,
          title: "Future visit",
          clinician: "Dr. A",
          facility: "Clinic",
          starts_at: new Date(now + 86400000).toISOString(),
          timezone: "UTC",
          status: "upcoming",
          reason: "",
          preparation: "",
          visit_note: "",
          version: 1,
        },
        {
          id: "past",
          profile_id: alex.id,
          title: "Past visit",
          clinician: "Dr. B",
          facility: "Clinic",
          starts_at: new Date(now - 86400000).toISOString(),
          timezone: "UTC",
          status: "completed",
          reason: "",
          preparation: "",
          visit_note: "",
          version: 1,
        },
      ],
    };
    const service: HealthService = {
      load: async (_h, profile) => (profile ? data : empty([alex])),
      mutate: vi.fn(),
      exportProfile: vi.fn(),
      deleteProfile: vi.fn(),
    };
    mount(service, "/apps/health/appointments");
    expect(
      await screen.findByRole("heading", { name: "Upcoming" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Future visit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Past and cancelled" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Past visit")).toBeInTheDocument();
  });
});
