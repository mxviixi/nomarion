import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { LocalDemoValue } from "../lib/localDemo";
import { LocalLunaPlanner } from "./LocalLunaPlanner";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function demoFixture(
  capture: LocalDemoValue["capture"] = vi.fn().mockResolvedValue({
    requestId: "unused",
    destination: "inbox",
    recordId: "unused",
    path: "/",
    version: null,
  }),
): LocalDemoValue {
  return {
    today: "2026-09-27",
    timezone: "America/Chicago",
    planningReferences: [
      {
        key: "home:task-1",
        source: "home",
        sourceId: "task-1",
        sourceVersion: 1,
        accessible: true,
        state: "open",
        allowedRecoveryActions: ["waiting"],
      },
      {
        key: "fitness:workout-1",
        source: "fitness",
        sourceId: "workout-1",
        sourceVersion: 1,
        accessible: true,
        state: "open",
        allowedRecoveryActions: ["waiting"],
      },
      {
        key: "health:physical-1",
        source: "health",
        sourceId: "physical-1",
        sourceVersion: 1,
        accessible: true,
        state: "open",
        allowedRecoveryActions: ["waiting"],
      },
    ],
    capture,
    setDailyCapacity: vi.fn(),
    createRoutine: vi.fn(),
    completeRoutineStep: vi.fn(),
    scheduleReminder: vi.fn(),
    snoozeReminder: vi.fn(),
    clearReminder: vi.fn(),
    recoverPlanning: vi.fn(),
  } as unknown as LocalDemoValue;
}

function openPlanner(demo = demoFixture()) {
  render(<LocalLunaPlanner demo={demo} />);
  fireEvent.click(screen.getByText("Plan with Luna"));
  return demo;
}

it("requires review and exposes the bounded proposal metadata", async () => {
  const demo = openPlanner();
  expect(
    screen.getByText(/Health content and unsupported or destructive actions/),
  ).toBeVisible();

  fireEvent.change(screen.getByLabelText("Capture title"), {
    target: { value: "Call the dentist" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Draft personal Inbox capture" }),
  );

  const review = screen.getByRole("region", { name: "Luna action review" });
  expect(within(review).getByText("Call the dentist")).toBeVisible();
  expect(within(review).getByText("Inbox")).toBeVisible();
  expect(within(review).getByText("personal")).toBeVisible();
  expect(within(review).getByText("Revision")).toBeVisible();
  expect(
    within(review).getByRole("button", { name: "Apply locally" }),
  ).toBeDisabled();

  fireEvent.click(
    within(review).getByLabelText("I reviewed this exact local action"),
  );
  fireEvent.click(
    within(review).getByRole("button", { name: "Apply locally" }),
  );
  await waitFor(() => expect(demo.capture).toHaveBeenCalledTimes(1));
  expect(vi.mocked(demo.capture).mock.calls[0][0]).toMatchObject({
    title: "Call the dentist",
    destination: "inbox",
    visibility: "personal",
    destinationConfirmed: true,
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Applied to this local demo session",
  );
});

it("keeps the same request identity when an exact action is retried", async () => {
  const capture = vi
    .fn<LocalDemoValue["capture"]>()
    .mockRejectedValueOnce(new Error("Temporary local failure"))
    .mockResolvedValue({
      requestId: "unused",
      destination: "inbox",
      recordId: "unused",
      path: "/",
      version: null,
    });
  openPlanner(demoFixture(capture));
  fireEvent.click(
    screen.getByRole("button", { name: "Draft personal Inbox capture" }),
  );
  const review = screen.getByRole("region", { name: "Luna action review" });
  fireEvent.click(
    within(review).getByLabelText("I reviewed this exact local action"),
  );
  fireEvent.click(
    within(review).getByRole("button", { name: "Apply locally" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Temporary local failure",
  );
  fireEvent.click(
    within(review).getByRole("button", { name: "Retry exact action" }),
  );
  await waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
  expect(capture.mock.calls[1][0].requestId).toBe(
    capture.mock.calls[0][0].requestId,
  );
});

it("revalidates edited proposals and allows rejection without mutation", () => {
  const demo = openPlanner();
  fireEvent.change(screen.getByLabelText("Capture title"), {
    target: { value: "First wording" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Draft personal Inbox capture" }),
  );
  let review = screen.getByRole("region", { name: "Luna action review" });
  expect(within(review).getByText("First wording")).toBeVisible();

  fireEvent.change(screen.getByLabelText("Capture title"), {
    target: { value: "Edited wording" },
  });
  fireEvent.click(
    within(review).getByRole("button", { name: "Save edited proposal" }),
  );
  review = screen.getByRole("region", { name: "Luna action review" });
  expect(within(review).getByText("Edited wording")).toBeVisible();
  expect(within(review).getByText("2")).toBeVisible();
  expect(
    within(review).getByLabelText("I reviewed this exact local action"),
  ).not.toBeChecked();

  fireEvent.click(
    within(review).getByRole("button", { name: "Reject proposal" }),
  );
  expect(
    screen.queryByRole("region", { name: "Luna action review" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Proposal rejected. Nothing changed.",
  );
  expect(demo.capture).not.toHaveBeenCalled();
});

it("requires explicit sharing and excludes Health from batch recovery", () => {
  openPlanner();
  const home = screen.getByRole("button", { name: "Draft shared Home task" });
  expect(home).toBeDisabled();
  fireEvent.click(
    screen.getByLabelText(
      "I understand that a Home task is shared with the household",
    ),
  );
  fireEvent.click(home);
  expect(
    within(
      screen.getByRole("region", { name: "Luna action review" }),
    ).getByText("household"),
  ).toBeVisible();

  fireEvent.click(
    screen.getByRole("button", { name: "Draft multi-item Waiting reset" }),
  );
  const review = screen.getByRole("region", { name: "Luna action review" });
  expect(within(review).getByText("Move 2 items to Waiting")).toBeVisible();
});

it("applies capacity, recovery, reminder, and routine presets through the demo facade", async () => {
  const demo = openPlanner();
  const applyCurrent = async () => {
    const review = screen.getByRole("region", { name: "Luna action review" });
    fireEvent.click(
      within(review).getByLabelText("I reviewed this exact local action"),
    );
    fireEvent.click(
      within(review).getByRole("button", { name: "Apply locally" }),
    );
    await screen.findByRole("status");
  };

  fireEvent.click(
    screen.getByRole("button", { name: "Draft capacity change" }),
  );
  await applyCurrent();
  expect(demo.setDailyCapacity).toHaveBeenCalledWith(
    { maxItems: 3, maxMinutes: 60 },
    expect.any(String),
  );

  fireEvent.click(
    screen.getByRole("button", { name: "Draft multi-item Waiting reset" }),
  );
  await applyCurrent();
  expect(demo.recoverPlanning).toHaveBeenCalledWith(
    ["home:task-1", "fitness:workout-1"],
    "waiting",
    expect.any(String),
  );

  fireEvent.click(
    screen.getByRole("button", { name: "Draft reminder due now" }),
  );
  await applyCurrent();
  expect(demo.scheduleReminder).toHaveBeenCalledWith(
    "home:task-1",
    expect.any(String),
    expect.any(String),
  );

  fireEvent.click(screen.getByRole("button", { name: "Draft daily routine" }));
  await applyCurrent();
  expect(demo.createRoutine).toHaveBeenCalledWith(
    "Morning reset",
    ["Check calendar", "Pack essentials"],
    expect.any(String),
  );
});
