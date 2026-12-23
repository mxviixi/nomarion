import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LifeInboxItem } from "../lib/lifePlanning";
import { ConnectedInboxManager } from "./ConnectedInboxManager";

const context = {
  householdId: "house",
  userId: "person",
  viewerId: "person",
};

function item(overrides: Partial<LifeInboxItem> = {}): LifeInboxItem {
  return {
    id: "inbox-1",
    householdId: "house",
    ownerId: "person",
    visibility: "personal",
    title: "Call landlord",
    details: "",
    date: null,
    time: null,
    timezone: "America/Chicago",
    estimatedMinutes: null,
    assigneeId: null,
    state: "open",
    version: 2,
    createdAt: "2026-09-27T12:00:00Z",
    updatedAt: "2026-09-27T12:00:00Z",
    ...overrides,
  };
}

function service(records: LifeInboxItem[] = [item()]) {
  return {
    listInbox: vi.fn().mockResolvedValue(records),
    listAssignees: vi.fn().mockResolvedValue([
      { id: "person", name: "Morgan" },
      { id: "partner", name: "Taylor" },
    ]),
    saveInbox: vi.fn().mockImplementation(async (_context, _request, input) =>
      item({
        ...input,
        version: input.version + 1,
      }),
    ),
    setInboxState: vi
      .fn()
      .mockResolvedValue(item({ state: "complete", version: 3 })),
    subscribe: vi.fn().mockReturnValue(vi.fn()),
  };
}

afterEach(cleanup);

describe("ConnectedInboxManager", () => {
  it("shows only actionable items and completes with the source version", async () => {
    const api = service([
      item(),
      item({ id: "done", state: "complete", title: "Done" }),
    ]);
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={() => "request-1"}
      />,
    );
    expect(await screen.findByText("Call landlord")).toBeVisible();
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Complete Call landlord" }),
    );
    await waitFor(() =>
      expect(api.setInboxState).toHaveBeenCalledWith(context, "request-1", {
        id: "inbox-1",
        version: 2,
        state: "complete",
      }),
    );
    expect(await screen.findByText("Inbox item completed.")).toBeVisible();
    expect(screen.queryByText("Call landlord")).not.toBeInTheDocument();
  });

  it("reuses the frozen request identity when a discarded item is retried", async () => {
    const api = service();
    api.setInboxState
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(item({ state: "discarded", version: 3 }));
    const createRequestId = vi.fn().mockReturnValue("request-retry");
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={createRequestId}
      />,
    );
    const discard = await screen.findByRole("button", {
      name: "Discard Call landlord",
    });
    fireEvent.click(discard);
    expect(await screen.findByText(/not confirmed/)).toBeVisible();
    fireEvent.click(discard);
    await waitFor(() => expect(api.setInboxState).toHaveBeenCalledTimes(2));
    expect(createRequestId).toHaveBeenCalledTimes(1);
    expect(api.setInboxState.mock.calls[0][1]).toBe("request-retry");
    expect(api.setInboxState.mock.calls[1][1]).toBe("request-retry");
  });

  it("does not retain records from a failed load", async () => {
    const api = service();
    api.listInbox.mockRejectedValue(new Error("unavailable"));
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={() => "request"}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Inbox items could not be loaded.",
    );
    expect(screen.queryByText("Call landlord")).not.toBeInTheDocument();
  });

  it("edits scheduling fields and explicitly confirms household delegation", async () => {
    const api = service();
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={() => "request-edit"}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit Call landlord" }),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Call property manager" },
    });
    fireEvent.change(screen.getByLabelText("Details"), {
      target: { value: "Ask about the repair" },
    });
    fireEvent.change(screen.getByLabelText("Date"), {
      target: { value: "2026-10-05" },
    });
    fireEvent.change(screen.getByLabelText("Time"), {
      target: { value: "09:30" },
    });
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Household" }));
    fireEvent.click(screen.getByLabelText(/Confirm everyone/));
    fireEvent.change(screen.getByLabelText("Assign to"), {
      target: { value: "partner" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(api.saveInbox).toHaveBeenCalledOnce());
    expect(api.saveInbox).toHaveBeenCalledWith(
      context,
      "request-edit",
      expect.objectContaining({
        id: "inbox-1",
        version: 2,
        title: "Call property manager",
        details: "Ask about the repair",
        date: "2026-10-05",
        time: "09:30",
        estimatedMinutes: 20,
        visibility: "household",
        visibilityConfirmed: true,
        assigneeId: "partner",
      }),
    );
    expect(await screen.findByText("Inbox item updated.")).toBeVisible();
  });

  it("moves an item to waiting without removing it", async () => {
    const api = service();
    api.setInboxState.mockResolvedValueOnce(
      item({ state: "waiting", version: 3 }),
    );
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={() => "request-wait"}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Move to waiting Call landlord",
      }),
    );
    expect(await screen.findByText("Moved to waiting.")).toBeVisible();
    expect(screen.getByText("Call landlord")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Move to open Call landlord" }),
    ).toBeVisible();
  });

  it("reuses an edit request only while its versioned payload is unchanged", async () => {
    const api = service();
    api.saveInbox
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(item({ title: "Call owner", version: 3 }));
    const createRequestId = vi
      .fn()
      .mockReturnValueOnce("edit-retry")
      .mockReturnValueOnce("changed-edit");
    render(
      <ConnectedInboxManager
        context={context}
        service={api}
        createRequestId={createRequestId}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit Call landlord" }),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Call owner" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/not confirmed/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.saveInbox).toHaveBeenCalledTimes(2));
    expect(api.saveInbox.mock.calls[0][1]).toBe("edit-retry");
    expect(api.saveInbox.mock.calls[1][1]).toBe("edit-retry");
    expect(createRequestId).toHaveBeenCalledOnce();
  });
});
