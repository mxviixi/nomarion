import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Proposal } from "../../shared/ai/catalog";
import { SAMPLE_PLAN } from "../lib/finance";
import { AIActionReview } from "./AIActionReview";
import type { AITransport } from "./AIChat";

const expires = new Date(Date.now() + 86400000).toISOString();

describe("Luna action review", () => {
  afterEach(cleanup);

  it("sends an edited full Finance plan as a revised proposal", async () => {
    const proposed = { ...SAMPLE_PLAN, spending: 6000 };
    const calls: Array<[string, RequestInit | undefined]> = [];
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      calls.push([path, options]);
      if (options?.method === "PATCH") return { revision: 8 };
      return { status: "applied" };
    }) as AITransport;
    const proposal: Proposal = {
      id: "finance",
      action_type: "finance.update_profile",
      payload: { plan: proposed },
      plan: proposed,
      before_plan: SAMPLE_PLAN,
      revision: 7,
      status: "pending",
      applied_at: null,
      expires_at: expires,
    };
    render(
      <AIActionReview
        proposal={proposal}
        busy={false}
        request={request}
        onRun={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    fireEvent.change(screen.getByLabelText(/Monthly household spending/), {
      target: { value: "6250" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() =>
      expect(
        calls.some(([path]) => path === "/ai/proposals/finance/apply"),
      ).toBe(true),
    );
    const patch = calls.find(([, options]) => options?.method === "PATCH");
    const body = JSON.parse(String(patch?.[1]?.body));
    expect(body.revision).toBe(7);
    expect(body.payload.plan).toEqual({ ...proposed, spending: 6250 });
  });

  it("edits a nullable Home date and a Notes block kind and text", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      calls.push([path, options]);
      return options?.method === "PATCH"
        ? { revision: 2 }
        : { status: "applied" };
    }) as AITransport;
    const home: Proposal = {
      id: "home",
      action_type: "home.create_task",
      payload: { title: "Check filters", due_date: null },
      plan: null,
      before_plan: null,
      revision: 1,
      status: "pending",
      applied_at: null,
      expires_at: expires,
    };
    const { rerender } = render(
      <AIActionReview
        proposal={home}
        busy={false}
        request={request}
        onRun={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    fireEvent.change(screen.getByLabelText("Due date"), {
      target: { value: "2026-10-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/ai/proposals/home",
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    expect(
      JSON.parse(
        String(
          calls.find(([path]) => path === "/ai/proposals/home")?.[1]?.body,
        ),
      ).payload.due_date,
    ).toBe("2026-10-03");

    const note: Proposal = {
      ...home,
      id: "note",
      action_type: "notes.append_block",
      payload: {
        note_id: "n1",
        expected_revision: 4,
        kind: "text",
        text: "Buy milk",
      },
    };
    rerender(
      <AIActionReview
        proposal={note}
        busy={false}
        request={request}
        onRun={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    fireEvent.change(screen.getByLabelText("Block type"), {
      target: { value: "check" },
    });
    fireEvent.change(screen.getByLabelText("Text to add"), {
      target: { value: "Buy oat milk" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/ai/proposals/note",
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const noteBody = JSON.parse(
      String(calls.find(([path]) => path === "/ai/proposals/note")?.[1]?.body),
    );
    expect(noteBody.payload).toMatchObject({
      kind: "check",
      text: "Buy oat milk",
    });
  });

  it("keeps personal Inbox capture review-only and sends edited typed fields", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      calls.push([path, options]);
      return options?.method === "PATCH"
        ? { revision: 2 }
        : { status: "applied" };
    }) as AITransport;
    const proposal: Proposal = {
      id: "life-inbox",
      action_type: "life.create_inbox",
      payload: {
        title: "Call the dentist",
        details: "Ask about Tuesday",
        scheduled_date: null,
        scheduled_time: null,
        timezone: "America/Chicago",
        estimated_minutes: 10,
      },
      plan: null,
      before_plan: null,
      revision: 1,
      review_required: true,
      automatic_eligible: false,
      status: "pending",
      applied_at: null,
      expires_at: expires,
    };
    render(
      <AIActionReview
        proposal={proposal}
        busy={false}
        request={request}
        onRun={() => {}}
        automaticActionsEnabled
      />,
    );
    expect(screen.getAllByText("Life · your personal Inbox")[0]).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    expect(
      screen.queryByRole("checkbox", { name: /Don’t show this review/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Routine actions currently require review."),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Call the pediatric dentist" },
    });
    fireEvent.change(screen.getByLabelText("Scheduled date"), {
      target: { value: "2026-10-06" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/ai/proposals/life-inbox/apply",
        expect.anything(),
      ),
    );
    const edit = calls.find(([path]) => path === "/ai/proposals/life-inbox");
    expect(JSON.parse(String(edit?.[1]?.body)).payload).toMatchObject({
      title: "Call the pediatric dentist",
      scheduled_date: "2026-10-06",
      timezone: "America/Chicago",
      estimated_minutes: 10,
    });
    const apply = calls.find(([path]) => path.endsWith("/apply"));
    expect(JSON.parse(String(apply?.[1]?.body))).toMatchObject({
      revision: 2,
      skipReview: false,
    });
  });
});
