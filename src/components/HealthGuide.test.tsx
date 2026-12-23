import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guideMeasurementOrder } from "../lib/healthGuide";
import { healthObservationLabels } from "../lib/healthTypes";
import { HealthGuide } from "./HealthGuide";
import type {
  HealthData,
  HealthProfile,
  HealthService,
} from "../lib/healthTypes";

const profile: HealthProfile = {
  id: "profile",
  owner_id: "owner",
  display_name: "Alex Example",
  timezone: "UTC",
  consent_version: "health-v1",
  adult_attested_at: "2026-09-13T12:00:00Z",
  version: 1,
};
const empty: HealthData = {
  profiles: [profile],
  grants: [],
  observations: [],
  records: [],
  appointments: [],
};
function mount(
  data = empty,
  mutate: HealthService["mutate"] = vi.fn(async () => ({ id: "saved" })),
) {
  const done = vi.fn();
  const accessLost = vi.fn();
  render(
    <HealthGuide
      household="house"
      profile={profile}
      data={data}
      owner
      service={{
        load: vi.fn(),
        mutate,
        exportProfile: vi.fn(),
        deleteProfile: vi.fn(),
      }}
      done={done}
      accessLost={accessLost}
    />,
  );
  return { done, accessLost, mutate };
}
function advance() {
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}
afterEach(cleanup);

describe("Guided health entry", () => {
  it("lets an owner skip every section without inventing medical records", async () => {
    const { mutate, done } = mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Skip remaining measurements" }),
    );
    for (let step = 0; step < 4; step++) advance();
    fireEvent.click(screen.getByRole("button", { name: "Finish review" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(
      "house",
      profile.id,
      expect.any(String),
      "guide_seen",
      {},
    );
  });

  it("keeps readings as history, updates existing records, and resumes a partial save without duplicates", async () => {
    const data: HealthData = {
      ...empty,
      observations: [
        {
          id: "old-weight",
          profile_id: profile.id,
          kind: "weight",
          value_primary: 150,
          value_secondary: null,
          value_text: "",
          unit: "lb",
          source: "manual",
          reference_range: "",
          note: "",
          observed_at: "2026-01-01T12:00:00Z",
          version: 1,
        },
      ],
      records: [
        {
          id: "allergy",
          profile_id: profile.id,
          kind: "allergy",
          title: "Example allergy",
          detail: "Old detail",
          schedule: "",
          status: "active",
          occurred_on: null,
          ended_on: null,
          version: 3,
        },
      ],
    };
    const mutate = vi
      .fn()
      .mockResolvedValueOnce({ id: "new-weight" })
      .mockRejectedValueOnce(new Error("network interrupted"))
      .mockResolvedValue({ id: "saved" });
    const { done } = mount(data, mutate);
    expect(screen.getByLabelText("Feet")).toHaveValue(null);
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(screen.getByLabelText("Weight")).toHaveValue(null);
    expect(screen.getByText(/Last recorded: 150 lb/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Weight"), {
      target: { value: "155" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add & next" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Skip remaining measurements" }),
    );
    advance();
    fireEvent.change(screen.getByLabelText("Details"), {
      target: { value: "Updated detail" },
    });
    advance();
    advance();
    advance();
    expect(
      screen.getByRole("heading", { name: "2 changes ready to save" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save all changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "1 of 2 entries confirmed saved",
    );
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    const failedRequest = mutate.mock.calls[1];
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(mutate.mock.calls[2]).toEqual(failedRequest);
    expect(
      mutate.mock.calls.filter((call) => call[3] === "observation_save"),
    ).toHaveLength(1);
    expect(mutate.mock.calls[0][4]).not.toHaveProperty("id");
    expect(mutate.mock.calls[1][4]).toMatchObject({
      id: "allergy",
      version: 3,
      detail: "Updated detail",
      ended_on: null,
    });
  });

  it("preserves draft inputs when moving back and validates added rows", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Add & next" }));
    expect(screen.getByRole("heading", { name: "Height" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Feet"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add & next" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Feet")).toHaveValue(5);
    fireEvent.click(screen.getByRole("button", { name: "Finish later" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Unsaved changes will be discarded",
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Feet")).toHaveValue(5);
  });

  it("serves every measurement in order without a type picker and allows skipping each", () => {
    mount();
    expect(screen.queryByLabelText("Measurement type")).not.toBeInTheDocument();
    expect(new Set(guideMeasurementOrder.map(({ kind }) => kind)).size).toBe(
      Object.keys(healthObservationLabels).length,
    );
    for (const { kind } of guideMeasurementOrder) {
      expect(
        screen.getByRole("heading", {
          name: healthObservationLabels[kind],
        }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    }
    expect(
      screen.getByRole("heading", { name: "Measurements ready for review" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/0 added/)).toBeInTheDocument();
  });

  it("retains skipped drafts, validates paired readings, and adds revisited measurements only once", async () => {
    const { mutate, done } = mount();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.change(screen.getByLabelText("Systolic (mmHg)"), {
      target: { value: "120" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add & next" }));
    expect(
      screen.getByRole("heading", { name: "Blood pressure" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Skip remaining measurements" }),
    );
    fireEvent.click(screen.getByText(/Add skipped measurements/));
    fireEvent.click(screen.getByRole("button", { name: "Add Blood pressure" }));
    expect(screen.getByLabelText("Systolic (mmHg)")).toHaveValue(120);
    fireEvent.change(screen.getByLabelText("Diastolic (mmHg)"), {
      target: { value: "80" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add & return" }));
    expect(screen.getByText(/1 added/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Blood pressure" }),
    );
    fireEvent.change(screen.getByLabelText("Systolic (mmHg)"), {
      target: { value: "118" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add & return" }));
    for (let step = 0; step < 4; step++) advance();
    fireEvent.click(screen.getByRole("button", { name: "Save all changes" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    const writes = vi
      .mocked(mutate)
      .mock.calls.filter((call) => call[3] === "observation_save");
    expect(writes).toHaveLength(1);
    expect(writes[0][4]).toMatchObject({
      kind: "blood_pressure",
      value_primary: "118",
      value_secondary: "80",
      unit: "mmHg",
    });
  });

  it("clears the guide when server authorization ends", async () => {
    const { accessLost, done } = mount(
      empty,
      vi.fn().mockRejectedValue(new Error("ACCESS_DENIED")),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Skip remaining measurements" }),
    );
    for (let step = 0; step < 4; step++) advance();
    fireEvent.click(screen.getByRole("button", { name: "Finish review" }));
    await waitFor(() => expect(accessLost).toHaveBeenCalled());
    expect(done).not.toHaveBeenCalled();
  });
});
