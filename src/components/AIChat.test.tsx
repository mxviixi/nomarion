import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { previewAction } from "../lib/ai/previewActions";
import { AIChat, type AITransport } from "./AIChat";
const conversation = (
  id: string,
  title = `Conversation ${id}`,
  overrides = {},
) => ({
  id,
  title,
  focus: "home",
  household_id: "house",
  created_at: "2026-09-01T00:00:00Z",
  last_activity_at: "2026-09-20T00:00:00Z",
  archived_at: null,
  favorite: false,
  category: "home",
  classification_source: "automatic",
  classification_confidence: 0.9,
  category_locked: false,
  expires_at: "2026-12-19T00:00:00Z",
  ...overrides,
});
const entitlements = {
  tier: "base",
  weekly: 350000,
  monthly: 1000000,
  wallet: 0,
  enabled: true,
  billingEnabled: false,
  models: [{ id: "gpt-5.6-luna", name: "Luna" }],
};
const threadData = { messages: [], attachments: [], proposals: [], run: null };
describe("assistant interface", () => {
  afterEach(cleanup);
  it("preserves drafts after network failure and reuses the same submission identity", async () => {
    const calls: { path: string; data: Record<string, unknown> }[] = [];
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      const data = options?.body ? JSON.parse(String(options.body)) : {};
      calls.push({ path, data });
      if (path === "/ai/entitlements")
        return {
          tier: "base",
          weekly: 350000,
          monthly: 1000000,
          wallet: 0,
          enabled: true,
          billingEnabled: false,
          models: [{ id: "gpt-5.6-luna", name: "Luna" }],
        };
      if (path.startsWith("/ai/conversations?"))
        return [
          {
            id: "thread",
            title: "My planning",
            focus: "finance",
            household_id: "house",
            created_at: "2026-09-01T00:00:00Z",
            last_activity_at: "2026-09-20T00:00:00Z",
            archived_at: null,
            favorite: false,
            category: "finance",
            classification_source: "automatic",
            classification_confidence: 0.9,
            category_locked: false,
            expires_at: "2026-12-19T00:00:00Z",
          },
        ];
      if (path === "/ai/conversations")
        return conversation("thread", "New conversation", {
          focus: "household",
        });
      if (path.endsWith("/runs")) throw new Error("Connection lost");
      return { messages: [], attachments: [], proposals: [], run: null };
    }) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "New conversation" }),
      ).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Assistant options" }));
    await screen.findByText(/350 included credits available/);
    fireEvent.change(screen.getByLabelText("Message Luna"), {
      target: { value: "Compare my options" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Connection lost");
    expect(screen.getByLabelText("Message Luna")).toHaveValue(
      "Compare my options",
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path.endsWith("/runs"))).toHaveLength(2),
    );
    const runs = calls.filter((c) => c.path.endsWith("/runs"));
    expect(runs[0].data.requestId).toBe(runs[1].data.requestId);
  });
  it("starts with a brand-new chat even when recent conversations exist", async () => {
    const item = conversation("existing", "Previous conversation");
    const request = vi.fn(async (path: string) =>
      path === "/ai/entitlements"
        ? entitlements
        : path.startsWith("/ai/conversations?")
          ? [item]
          : threadData,
    ) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "New conversation" }),
      ).toBeEnabled(),
    );
    expect(screen.getByText("Think it through together.")).toBeInTheDocument();
    expect(screen.getByLabelText("Message Luna")).toHaveValue("");
    expect(request).not.toHaveBeenCalledWith("/ai/conversations/existing");
    fireEvent.click(screen.getByRole("button", { name: "Chats" }));
    expect(
      await screen.findByText("Previous conversation"),
    ).toBeInTheDocument();
  });
  it("opens a recent-first list, limits it to eight, selects a chat, and opens the full library", async () => {
    const threads = Array.from({ length: 10 }, (_, index) =>
      conversation(String(index), `Chat ${index}`),
    );
    const request = vi.fn(async (path: string) =>
      path === "/ai/entitlements"
        ? entitlements
        : path.startsWith("/ai/conversations?")
          ? threads
          : threadData,
    ) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    const chats = await screen.findByRole("button", { name: "Chats" });
    fireEvent.click(chats);
    const recent = await screen.findByRole("dialog", { name: "Chats" });
    expect(chats).toHaveAttribute("aria-expanded", "true");
    expect(recent.querySelectorAll(".ai-history-list > li")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: /Chat 3.*Active/ }));
    expect(
      screen.queryByRole("dialog", { name: "Chats" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("Message Luna")).toHaveFocus(),
    );
    fireEvent.click(chats);
    fireEvent.click(
      await screen.findByRole("button", { name: "Browse all conversations" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "All conversations" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Back to recent conversations" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Conversation status" }),
    ).toHaveValue("active");
    expect(
      screen.getByRole("button", { name: "More filters" }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", { name: "Back to recent conversations" }),
    );
    expect(screen.getByRole("dialog", { name: "Chats" })).toBeInTheDocument();
  });
  it("keeps transient surfaces mutually exclusive and restores focus on Escape and outside dismissal", async () => {
    const request = vi.fn(async (path: string) =>
      path === "/ai/entitlements"
        ? entitlements
        : path.startsWith("/ai/conversations?")
          ? [conversation("one")]
          : threadData,
    ) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    const chats = await screen.findByRole("button", { name: "Chats" });
    fireEvent.click(chats);
    fireEvent.click(screen.getByRole("button", { name: "Assistant options" }));
    expect(
      screen.queryByRole("dialog", { name: "Chats" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Assistant options" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Assistant options" }),
      ).toHaveFocus(),
    );
    fireEvent.click(chats);
    fireEvent.pointerDown(document.body);
    expect(
      screen.queryByRole("dialog", { name: "Chats" }),
    ).not.toBeInTheDocument();
  });
  it("isolates row overflow actions and confirms deletion with the conversation name", async () => {
    const item = conversation("one", "House project");
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === "/ai/entitlements") return entitlements;
      if (path.startsWith("/ai/conversations?")) return [item];
      if (path.endsWith("/favorite")) return { ...item, favorite: true };
      if (options?.method === "DELETE") return {};
      return threadData;
    }) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Chats" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Actions for House project" }),
    );
    expect(request).not.toHaveBeenCalledWith(
      "/ai/conversations/one",
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Favorite" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/ai/conversations/one/favorite",
        expect.anything(),
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for House project" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      screen.getByRole("alertdialog", { name: "Delete “House project”?" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Delete conversation" }),
    );
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("/ai/conversations/one", {
        method: "DELETE",
      }),
    );
  });
  it("keeps category undo and archive actions in the library row menu", async () => {
    const item = conversation("one", "House project");
    const request = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === "/ai/entitlements") return entitlements;
      if (path.startsWith("/ai/conversations?")) return [item];
      if (path.endsWith("/category"))
        return {
          ...item,
          category: JSON.parse(String(options?.body)).category,
          category_locked: true,
        };
      if (path.endsWith("/archive"))
        return { ...item, archived_at: "2026-09-26T00:00:00Z" };
      return threadData;
    }) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Chats" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Browse all conversations" }),
    );
    await screen.findByRole("dialog", { name: "All conversations" });
    fireEvent.click(
      await screen.findByRole("button", { name: "Actions for House project" }),
    );
    fireEvent.change(
      screen.getByRole("combobox", { name: "Category for House project" }),
      { target: { value: "finance" } },
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Undo category change" }),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for House project" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/ai/conversations/one/archive",
        expect.anything(),
      ),
    );
  });
  it("debounces server search and ignores stale responses", async () => {
    const resolvers: Record<string, (value: unknown) => void> = {};
    const request = vi.fn((path: string) => {
      if (path === "/ai/entitlements") return Promise.resolve(entitlements);
      if (path.includes("q=old"))
        return new Promise((resolve) => {
          resolvers.old = resolve;
        });
      if (path.includes("q=new"))
        return new Promise((resolve) => {
          resolvers.new = resolve;
        });
      if (path.startsWith("/ai/conversations?"))
        return Promise.resolve([conversation("initial", "Initial")]);
      return Promise.resolve(threadData);
    }) as AITransport;
    render(
      <MemoryRouter>
        <AIChat household="house" request={request} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Chats" }));
    const search = screen.getByRole("searchbox", {
      name: "Search recent conversations",
    });
    fireEvent.change(search, { target: { value: "old" } });
    await new Promise((resolve) => setTimeout(resolve, 220));
    fireEvent.change(search, { target: { value: "new" } });
    await new Promise((resolve) => setTimeout(resolve, 220));
    resolvers.new([conversation("new", "New result")]);
    expect(await screen.findByText("New result")).toBeInTheDocument();
    resolvers.old([conversation("old", "Old result")]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("Old result")).not.toBeInTheDocument();
  });
});

it("keeps Luna action review after sending and does not auto-open historical proposals", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const proposal = previewAction("record a workout")!;
  const item = conversation("action-thread", "Workout request");
  let submitted = false;
  const request = vi.fn(async (path: string) => {
    if (path === "/ai/entitlements")
      return { ...entitlements, automaticActionsEnabled: true };
    if (path.startsWith("/ai/conversations?")) return submitted ? [item] : [];
    if (path === "/ai/conversations") return item;
    if (path.endsWith("/runs")) {
      submitted = true;
      return {};
    }
    return { ...threadData, proposals: submitted ? [proposal] : [] };
  }) as AITransport;
  render(
    <MemoryRouter>
      <AIChat household="house" request={request} />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "New conversation" }),
    ).toBeEnabled(),
  );
  fireEvent.change(screen.getByLabelText("Message Luna"), {
    target: { value: "Record a workout" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(
    await screen.findByRole("button", { name: "Confirm and save" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  fireEvent.click(screen.getByRole("button", { name: "Chats" }));
  fireEvent.click(
    await screen.findByRole("button", { name: /Workout request.*Active/ }),
  );
  expect(
    await screen.findByRole("button", { name: "Review changes" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Confirm and save" }),
  ).not.toBeInTheDocument();
  cleanup();
});
