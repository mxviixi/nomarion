import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
} from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type {
  CaptureCommand,
  CaptureDestination,
  CaptureReceipt,
} from "../lib/capture";
import { NoteNavigationProvider } from "../lib/noteNavigation";
import { LifeCapture } from "./LifeCapture";

const requestIds = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

function receiptFor(command: CaptureCommand): CaptureReceipt {
  return {
    requestId: command.requestId,
    destination: command.destination,
    recordId: `record-${command.requestId}`,
    path: "/local/add",
    version: 1,
  };
}

function allSupported(destination: CaptureDestination) {
  return ["inbox", "home-task", "note", "fitness-plan"].includes(destination);
}

function renderCapture(
  submit: (command: CaptureCommand) => Promise<CaptureReceipt>,
  overrides: Partial<ComponentProps<typeof LifeCapture>> = {},
) {
  let index = 0;
  return render(
    <LifeCapture
      submit={submit}
      supports={allSupported}
      timezone="America/Chicago"
      householdLabel="River household"
      createRequestId={() => requestIds[index++] ?? requestIds[2]}
      {...overrides}
    />,
  );
}

beforeAll(() => {
  // Node's fetch Request rejects jsdom's AbortSignal. These router tests have no loaders.
  const NativeRequest = globalThis.Request;
  globalThis.Request = class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(input, { ...init, signal: undefined });
    }
  };
  // jsdom exposes dialog elements without the modal methods used by the guard.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LifeCapture", () => {
  it("defaults to a title-only personal Inbox capture and returns focus after save", async () => {
    let resolve!: (receipt: CaptureReceipt) => void;
    const submit = vi.fn(
      (command: CaptureCommand) =>
        new Promise<CaptureReceipt>((done) => {
          resolve = done;
        }),
    );
    const onSaved = vi.fn();
    renderCapture(submit, { onSaved });

    expect(screen.getByRole("radio", { name: /Personal Inbox/ })).toBeChecked();
    expect(
      within(
        screen.getByRole("region", { name: "Capture destination review" }),
      ).getByText("Personal Inbox · Only you"),
    ).toBeInTheDocument();

    const title = screen.getByLabelText("What do you want to remember?");
    fireEvent.change(title, { target: { value: "Call the dentist" } });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));

    expect(screen.getByRole("status")).toHaveTextContent("Saving…");
    expect(submit).toHaveBeenCalledTimes(1);
    const command = submit.mock.calls[0][0];
    expect(command).toEqual({
      requestId: requestIds[0],
      title: "Call the dentist",
      details: "",
      destination: "inbox",
      visibility: "personal",
      date: null,
      time: null,
      timezone: "America/Chicago",
      estimatedMinutes: null,
      assigneeId: null,
      destinationConfirmed: true,
      visibilityConfirmed: false,
    });
    expect(Object.isFrozen(command)).toBe(true);

    await act(async () => resolve(receiptFor(command)));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Saved. Ready for another capture.",
    );
    expect(title).toHaveValue("");
    expect(title).toHaveFocus();
    expect(onSaved).toHaveBeenCalledWith(receiptFor(command));
  });

  it("shows only truthful destination fields, visibility, and availability", async () => {
    const submit = vi.fn(async (command: CaptureCommand) =>
      receiptFor(command),
    );
    renderCapture(submit, {
      supports: (destination) => destination !== "note",
      members: [
        { id: "member-alex", name: "Alex" },
        { id: "member-sam", name: "Sam" },
      ],
    });

    expect(
      screen.getByRole("radio", { name: /Household note/ }),
    ).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Health/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Travel/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /Shared Home task/ }));
    expect(
      screen.getByText("Shared Home task · Shared with River household"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Date Optional/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Assignee/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Time Optional/)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Estimate in minutes/),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Replace the air filter" },
    });
    fireEvent.change(screen.getByLabelText(/Date Optional/), {
      target: { value: "2026-10-01" },
    });
    fireEvent.change(screen.getByLabelText(/Assignee/), {
      target: { value: "member-sam" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({
      destination: "home-task",
      visibility: "household",
      date: "2026-10-01",
      time: null,
      estimatedMinutes: null,
      assigneeId: "member-sam",
      visibilityConfirmed: true,
    });
  });

  it("requires a date for Fitness and includes only its supported optional estimate", async () => {
    const submit = vi.fn(async (command: CaptureCommand) =>
      receiptFor(command),
    );
    renderCapture(submit);

    fireEvent.click(screen.getByRole("radio", { name: /Personal Fitness/ }));
    expect(screen.getByText("Personal Fitness · Only you")).toBeInTheDocument();
    expect(screen.getByLabelText("Date Required")).toBeRequired();
    expect(screen.getByLabelText(/Estimate in minutes/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Time Optional/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Assignee/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Mobility session" },
    });
    fireEvent.change(screen.getByLabelText("Date Required"), {
      target: { value: "2026-10-03" },
    });
    fireEvent.change(screen.getByLabelText(/Estimate in minutes/), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({
      destination: "fitness-plan",
      visibility: "personal",
      date: "2026-10-03",
      time: null,
      estimatedMinutes: 20,
      assigneeId: null,
    });
  });

  it("freezes the command and draft across an uncertain retry", async () => {
    const submit = vi
      .fn<(command: CaptureCommand) => Promise<CaptureReceipt>>()
      .mockRejectedValueOnce(new Error("Network outcome unknown"))
      .mockImplementationOnce(async (command) => receiptFor(command));
    renderCapture(submit);

    const title = screen.getByLabelText("What do you want to remember?");
    fireEvent.change(title, { target: { value: "Refill prescription" } });
    fireEvent.change(screen.getByLabelText(/Details/), {
      target: { value: "Ask about the generic" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));

    const retry = await screen.findByRole("button", {
      name: "Retry same save",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Save not confirmed");
    expect(title).toHaveValue("Refill prescription");
    expect(title).toBeDisabled();
    expect(retry).toHaveFocus();

    fireEvent.click(retry);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Retrying the same save…",
    );
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0]).toBe(submit.mock.calls[0][0]);
    expect(submit.mock.calls[1][0].requestId).toBe(requestIds[0]);
    await screen.findByText("Saved. Ready for another capture.");
  });

  it("keeps draft values but allocates a new request when the user edits after failure", async () => {
    const submit = vi
      .fn<(command: CaptureCommand) => Promise<CaptureReceipt>>()
      .mockRejectedValueOnce(new Error("Not confirmed"))
      .mockImplementationOnce(async (command) => receiptFor(command));
    renderCapture(submit);

    const title = screen.getByLabelText("What do you want to remember?");
    fireEvent.change(title, { target: { value: "Plan groceries" } });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit instead" }),
    );

    expect(title).toBeEnabled();
    expect(title).toHaveValue("Plan groceries");
    expect(title).toHaveFocus();
    fireEvent.change(title, { target: { value: "Plan groceries tonight" } });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0].requestId).toBe(requestIds[1]);
    expect(submit.mock.calls[1][0].requestId).not.toBe(
      submit.mock.calls[0][0].requestId,
    );
  });

  it("warns before canceling or leaving with a draft", () => {
    const submit = vi.fn(async (command: CaptureCommand) =>
      receiptFor(command),
    );
    const confirmAbandon = vi.fn(() => false);
    const onCancel = vi.fn();
    renderCapture(submit, { confirmAbandon, onCancel });

    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Keep this thought" },
    });
    const beforeUnload = new Event("beforeunload", {
      bubbles: false,
      cancelable: true,
    });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirmAbandon).toHaveBeenCalledWith(
      "Discard this capture draft? Your unsaved information will be lost.",
    );
    expect(onCancel).not.toHaveBeenCalled();

    confirmAbandon.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("What do you want to remember?")).toHaveValue(
      "",
    );
  });

  it("blocks internal navigation and retries a frozen command with the same identity", async () => {
    const submit = vi
      .fn<(command: CaptureCommand) => Promise<CaptureReceipt>>()
      .mockRejectedValue(new Error("Network outcome unknown"));
    let requestIndex = 0;
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <NoteNavigationProvider>
              <Outlet />
            </NoteNavigationProvider>
          ),
          children: [
            {
              path: "add",
              element: (
                <>
                  <LifeCapture
                    submit={submit}
                    supports={allSupported}
                    timezone="America/Chicago"
                    createRequestId={() =>
                      requestIds[requestIndex++] ?? requestIds[2]
                    }
                  />
                  <Link to="/today">Today</Link>
                </>
              ),
            },
            { path: "today", element: <h1>Today</h1> },
          ],
        },
      ],
      { initialEntries: ["/add"] },
    );
    render(<RouterProvider router={router} />);

    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Keep the frozen capture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save capture" }));
    await screen.findByRole("button", { name: "Retry same save" });

    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    await screen.findByRole("dialog", {
      name: "Your changes haven’t saved yet",
    });
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0]).toBe(submit.mock.calls[0][0]);
    expect(submit.mock.calls[1][0].requestId).toBe(requestIds[0]);
    expect(router.state.location.pathname).toBe("/add");

    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(screen.getByLabelText("What do you want to remember?")).toHaveValue(
      "Keep the frozen capture",
    );
    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    await screen.findByRole("dialog", {
      name: "Your changes haven’t saved yet",
    });
    fireEvent.click(screen.getByRole("button", { name: "Discard and leave" }));
    expect(await screen.findByRole("heading", { name: "Today" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/today");
  });
});
