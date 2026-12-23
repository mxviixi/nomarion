import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHealthPreviewService, HealthPreview } from "./HealthPreview";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(cleanup);

function mount(path = "/local/health/overview") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/local/health/:section?" element={<HealthPreview />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Health preview", () => {
  it("renders the production workspace with an adult-owned fictional profile", async () => {
    mount();
    expect(
      await screen.findByRole("heading", { name: "Health" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Fictional adult profile")).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Guided update" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Child|guardian|dependent/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/design option|personal chart/i),
    ).not.toBeInTheDocument();
  });

  it("starts private and grants only named household access", async () => {
    mount("/local/health/access");
    expect((await screen.findAllByText("Private")).length).toBeGreaterThan(0);
    const access = await screen.findByLabelText("Access for Sam Morgan");
    expect(access).toHaveValue("none");
    fireEvent.change(access, { target: { value: "view" } });
    fireEvent.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() =>
      expect(screen.getByText("Health access updated.")).toBeInTheDocument(),
    );
    expect(access).toHaveValue("view");
  });

  it("uses the real workspace entry form for fictional measurements", async () => {
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: /Add health entry/ }),
    );
    expect(
      screen.getByRole("dialog", { name: /Add health entry/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Type")).toHaveTextContent("Blood pressure");
    expect(screen.getByLabelText("Type")).toHaveTextContent("Custom result");
  });

  it("denies unrelated profiles and makes repeated requests idempotent", async () => {
    const service = createHealthPreviewService();
    await expect(
      service.load("health-preview-household", "someone-else"),
    ).rejects.toThrow("ACCESS_DENIED");
    const payload = {
      kind: "weight",
      value_primary: "160",
      value_secondary: "",
      value_text: "",
      unit: "lb",
      source: "manual",
      reference_range: "",
      observed_at: new Date().toISOString(),
      note: "",
    };
    const first = await service.mutate(
      "health-preview-household",
      "alex-health-profile",
      "same-request",
      "observation_save",
      payload,
    );
    const replay = await service.mutate(
      "health-preview-household",
      "alex-health-profile",
      "same-request",
      "observation_save",
      payload,
    );
    expect(replay).toEqual(first);
    const saved = await service.load(
      "health-preview-household",
      "alex-health-profile",
    );
    expect(
      saved.observations.filter((item) => item.id === first.id),
    ).toHaveLength(1);
  });
});
