import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { HomeWorkspace } from "./HomePage";
import { createHomePreview } from "../lib/homePreview";
import type { HomeService } from "../lib/homeTypes";
import { NoteNavigationProvider } from "../lib/noteNavigation";
beforeAll(() => {
  const NativeRequest = globalThis.Request;
  globalThis.Request = class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(input, { ...init, signal: undefined });
    }
  };
});
function mount(service: HomeService, path = "/apps/home/overview") {
  const router = createMemoryRouter(
    [
      {
        path: "/apps/home/:section?/:recordId?",
        element: (
          <NoteNavigationProvider>
            <HomeWorkspace
              household="preview"
              name="Maple"
              members={[{ id: "alex", name: "Alex" }]}
              service={service}
            />
          </NoteNavigationProvider>
        ),
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("Home workspace", () => {
  it("shows a chronological agenda by default and recurrence as a secondary view", async () => {
    mount(createHomePreview().service, "/apps/home/schedule");
    const agenda = await screen.findByRole("heading", {
      name: "Upcoming by date",
    });
    expect(agenda.closest(".home-panel")).toHaveClass("home-schedule-panel");
    expect(
      screen.queryByRole("heading", { name: "Daily" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "By recurrence" }));
    const daily = await screen.findByRole("heading", { name: "Daily" });
    const weekly = screen.getByRole("heading", { name: "Weekly" });
    const monthly = screen.getByRole("heading", { name: "Monthly" });
    expect(daily.closest(".home-panel")).toHaveClass("home-schedule-panel");
    expect(weekly.closest(".home-panel")).toHaveClass("home-schedule-panel");
    expect(monthly.closest(".home-panel")).toHaveClass("home-schedule-panel");
    expect(daily.closest(".home-panel")).not.toBe(
      weekly.closest(".home-panel"),
    );
    expect(weekly.closest(".home-panel")).not.toBe(
      monthly.closest(".home-panel"),
    );
    expect(
      screen.getByRole("heading", { name: "Quarterly" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yearly" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "Replace hallway air filter" }),
    ).not.toHaveLength(0);
  });
  it("uses task language and keeps optional task fields collapsed on creation", async () => {
    mount(createHomePreview().service);
    fireEvent.click(await screen.findByRole("button", { name: "Add task" }));
    expect(
      screen.getByRole("dialog", { name: "Add a task" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Task")).toBeVisible();
    expect(
      screen.getByText("More details").closest("details"),
    ).not.toHaveAttribute("open");
  });
  it("opens quick-add task and supply routes with the intended form", async () => {
    mount(createHomePreview().service, "/apps/home/schedule?add=task");
    expect(
      await screen.findByRole("dialog", { name: "Add a task" }),
    ).toBeInTheDocument();
    cleanup();
    mount(createHomePreview().service, "/apps/home/inventory?add=supply");
    expect(
      await screen.findByRole("dialog", { name: "Add item" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Type")).toHaveValue("supply");
  });
  it("completes maintenance, consumes one supply and shows replenishment need", async () => {
    const preview = createHomePreview();
    mount(preview.service);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Complete Replace hallway air filter",
      }),
    );
    expect(screen.getByText(/Next due:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm completion" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Confirm completion" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/1 each in stock/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "2 Low-stock supplies" }),
    ).toBeInTheDocument();
  });
  it("preserves input and reuses request identity when a save response is uncertain", async () => {
    const preview = createHomePreview();
    const calls: string[] = [];
    let failed = false;
    const service: HomeService = {
      ...preview.service,
      mutate: async (h, id, op, payload) => {
        calls.push(id);
        const r = await preview.service.mutate(h, id, op, payload);
        if (!failed) {
          failed = true;
          throw new Error("Response lost");
        }
        return r;
      },
    };
    mount(service);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Complete Replace hallway air filter",
      }),
    );
    fireEvent.change(screen.getByLabelText("Service note"), {
      target: { value: "Changed the filter" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm completion" }));
    expect(await screen.findByText("Response lost")).toBeInTheDocument();
    expect(screen.getByLabelText("Service note")).toHaveValue(
      "Changed the filter",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Retry confirm completion" }),
    );
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]).toBe(calls[1]);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Complete Replace hallway air filter",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/1 each in stock/)).toBeInTheDocument();
  });
  it("clears records and forms on detected membership loss", async () => {
    const preview = createHomePreview();
    let denied = false;
    const service: HomeService = {
      ...preview.service,
      load: async (h) => {
        if (denied) throw new Error("ACCESS_DENIED");
        return preview.service.load(h);
      },
    };
    mount(service);
    await screen.findByRole("link", { name: "Replace hallway air filter" });
    denied = true;
    act(() => window.dispatchEvent(new Event("focus")));
    expect(
      await screen.findByText(/Household access ended/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Replace hallway air filter" }),
    ).not.toBeInTheDocument();
  });
  it("blocks browser navigation from an unsaved item form", async () => {
    const router = mount(createHomePreview().service);
    fireEvent.click(await screen.findByRole("button", { name: "Add item" }));
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), {
      target: { value: "Unfinished item" },
    });
    await act(async () => {
      await router.navigate("/apps/home/inventory");
    });
    expect(
      await screen.findByText("Your changes haven’t saved yet"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(screen.getByLabelText("Name", { exact: true })).toHaveValue(
      "Unfinished item",
    );
  });
});
