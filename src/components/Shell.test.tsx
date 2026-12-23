import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Shell } from "./Shell";
const householdState = vi.hoisted(() => ({
  households: [{ id: "house", name: "Maple" }],
  current: { id: "house", name: "Maple" } as {
    id: string;
    name: string;
  } | null,
  setCurrentId: vi.fn(),
  loading: false,
  error: null as string | null,
  refresh: vi.fn(),
}));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
vi.mock("../lib/households", () => ({
  useHouseholds: () => ({
    ...householdState,
    membership: { is_admin: false },
  }),
}));
vi.mock("./AIChatPanel", () => ({ AIChatPanel: () => null }));
vi.mock("./ThemeToggle", () => ({ ThemeToggle: () => <button>Theme</button> }));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  householdState.households = [{ id: "house", name: "Maple" }];
  householdState.current = { id: "house", name: "Maple" };
  householdState.setCurrentId.mockClear();
  householdState.loading = false;
  householdState.error = null;
  householdState.refresh.mockClear();
});
describe("Life navigation", () => {
  it("keeps personal and household spaces visible for a household of one", async () => {
    render(
      <MemoryRouter initialEntries={["/notes"]}>
        <Shell>
          <p>Notes content</p>
        </Shell>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const sidebar = screen.getByRole("complementary");
    expect(within(sidebar).getAllByText("Maple")).toHaveLength(2);
    expect(
      within(sidebar).getByRole("navigation", { name: "Primary" }),
    ).toHaveTextContent("TodayLife");
    expect(
      within(sidebar).getByRole("navigation", { name: "Personal spaces" }),
    ).toHaveTextContent("Fitness");
    expect(
      within(sidebar).getByRole("navigation", { name: "Household spaces" }),
    ).toHaveTextContent("FinanceTravelHomeNotes");
    const mobile = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(mobile).getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(within(mobile).getByRole("link", { name: "Life" })).toHaveAttribute(
      "href",
      "/life",
    );
    expect(within(mobile).getByRole("link", { name: "Add" })).toHaveAttribute(
      "href",
      "/add",
    );
    expect(within(mobile).getByRole("link", { name: "Luna" })).toHaveAttribute(
      "href",
      "/ai",
    );
    fireEvent.click(within(mobile).getByRole("button", { name: "You" }));
    const dialog = await screen.findByRole("dialog", { name: "You" });
    expect(within(dialog).getByText("Maple")).toBeVisible();
    expect(
      within(dialog).getByRole("link", { name: "Account & settings" }),
    ).toHaveAttribute("href", "/account");
    expect(
      within(dialog).queryByRole("link", { name: "Household settings" }),
    ).not.toBeInTheDocument();
  });
  it("switches context when a person belongs to multiple households", () => {
    householdState.households = [
      { id: "house", name: "Maple" },
      { id: "cabin", name: "Cabin" },
    ];
    render(
      <MemoryRouter initialEntries={["/life"]}>
        <Shell>
          <p>Life content</p>
        </Shell>
      </MemoryRouter>,
    );
    fireEvent.change(
      screen.getByRole("combobox", { name: "Household context" }),
      {
        target: { value: "cabin" },
      },
    );
    expect(householdState.setCurrentId).toHaveBeenCalledWith("cabin");
  });
  it("keeps navigation mounted while household context loads", () => {
    householdState.households = [];
    householdState.current = null;
    householdState.loading = true;
    render(
      <MemoryRouter>
        <Shell>
          <p>Private content</p>
        </Shell>
      </MemoryRouter>,
    );
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeVisible();
    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeVisible();
    expect(screen.queryByText("Private content")).not.toBeInTheDocument();
    expect(screen.queryByText("Preparing your spaces")).not.toBeInTheDocument();
  });
  it("keeps navigation and an actionable retry when bootstrap fails", () => {
    householdState.households = [];
    householdState.current = null;
    householdState.error = "Network unavailable";
    render(
      <MemoryRouter>
        <Shell>
          <p>Private content</p>
        </Shell>
      </MemoryRouter>,
    );
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Network unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(householdState.refresh).toHaveBeenCalledOnce();
  });
});
