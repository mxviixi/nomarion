import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import RecurringFinancePage from "./RecurringFinancePage";
import { decodeSchedules } from "../lib/recurringFinanceStore";

const fixture = vi.hoisted(() => ({
  rpc: vi.fn(),
  household: "home",
  user: "a",
}));
vi.mock("../lib/supabase", () => ({ supabase: { rpc: fixture.rpc } }));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({ user: fixture.user ? { id: fixture.user } : null }),
}));
vi.mock("../lib/households", () => ({
  useHouseholds: () => ({
    current: { id: fixture.household },
    membership: { household_id: fixture.household, user_id: fixture.user },
    loading: false,
  }),
}));

const item = {
  id: "schedule",
  ownerId: "a",
  version: 1,
  kind: "Expense",
  category: "Housing",
  name: "Rent",
  cents: 150000,
  paused: false,
  start: "2020-01-01",
  interval: { unit: "months", every: 1 },
};
const second = {
  ...item,
  id: "second",
  ownerId: "b",
  kind: "Income",
  name: "Salary",
  category: "Paycheck",
  cents: 400000,
};
const members = [
  { id: "a", name: "Alex", income: 5000, spending: 2400 },
  { id: "b", name: "Blair", income: null, spending: null },
];
function response(
  items = [item, second],
  householdId = fixture.household,
  viewerId = fixture.user,
) {
  return { data: { items, householdId, viewerId, members }, error: null };
}
const failed = { data: null, error: { code: "network" } };
const denied = { data: null, error: { code: "42501" } };
const page = () => (
  <MemoryRouter>
    <RecurringFinancePage />
  </MemoryRouter>
);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const loaded = () => screen.findByRole("button", { name: /Edit Rent/ });

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  fixture.user = "a";
  fixture.household = "home";
  fixture.rpc.mockReset().mockImplementation(async () => response());
});
afterEach(cleanup);

it("shows household amounts beside saved plans, limits Mine to the owner and prevents peer editing", async () => {
  render(page());
  await loaded();
  expect(fixture.rpc).toHaveBeenCalledWith("recurring_finance_snapshot", {
    p_household_id: "home",
    p_actor_id: "a",
  });
  expect(screen.queryByText(/Sample data/)).toBeNull();
  fireEvent.click(screen.getByText("Compare with saved profiles"));
  const table = within(screen.getByRole("table"));
  expect(table.getByText("$1,500.00")).toBeVisible();
  expect(table.getByText("$2,400.00")).toBeVisible();
  expect(table.queryByText("$3,900.00")).toBeNull();
  expect(screen.getByText(/1 of 2 profiles saved/)).toBeVisible();
  click(/View Salary, Blair/);
  expect(screen.getByLabelText("Transaction name")).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Delete transaction" }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  click("Close");
  click("Mine");
  expect(screen.queryByText("Salary")).toBeNull();
  expect(table.getByText("$0.00")).toBeVisible();
  expect(screen.queryByText(/incomplete/)).toBeNull();
  expect(fixture.rpc).toHaveBeenCalledTimes(1);
});

it("keeps a failed create open and retries with the same ID without writing the plan", async () => {
  fixture.rpc
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(failed)
    .mockImplementationOnce(async (_rpc, args) =>
      response([
        { ...args.p_details, ownerId: "a", version: 1, id: args.p_id },
      ]),
    );
  render(page());
  await screen.findByText(/Add a transaction to start/);
  click("Add transaction");
  change("Transaction name", "Coffee");
  change("Amount (USD)", "7.45");
  const submit = () =>
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Add transaction",
      }),
    );
  submit();
  await screen.findByText(/Couldn’t confirm/);
  expect(screen.getByLabelText("Amount (USD)")).toHaveValue("7.45");
  submit();
  await screen.findByRole("button", { name: /Edit Coffee/ });
  const [, first, retry] = fixture.rpc.mock.calls;
  expect(first).toEqual(retry);
  expect(first[0]).toBe("change_recurring_transaction");
  expect(first[1]).toMatchObject({
    p_household_id: "home",
    p_actor_id: "a",
    p_expected_version: 0,
    p_delete: false,
    p_details: { name: "Coffee", cents: 745 },
  });
  expect(first[1].p_details).not.toHaveProperty("ownerId");
  expect(fixture.rpc).toHaveBeenCalledTimes(3);
});

it("keeps the original draft version across refresh and requires reload on a conflict", async () => {
  const changed = response([{ ...item, version: 2, name: "Updated" }]);
  fixture.rpc
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(changed)
    .mockResolvedValueOnce({ error: { code: "PT409" } })
    .mockResolvedValueOnce(changed);
  render(page());
  fireEvent.click(await loaded());
  change("Transaction name", "Draft");
  fireEvent.focus(window);
  await screen.findByText("Updated");
  click("Save changes");
  await screen.findByText(/changed or was deleted/);
  expect(screen.getByLabelText("Transaction name")).toHaveValue("Draft");
  expect(fixture.rpc.mock.calls[2][1].p_expected_version).toBe(1);
  expect(button("Save changes")).toBeDisabled();
  click("Discard draft and reload");
  await screen.findByRole("button", { name: /Edit Updated/ });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("ignores a late household response, clears drafts across accounts and clears rows on sign-out", async () => {
  let release!: (value: ReturnType<typeof response>) => void;
  const old = response();
  fixture.rpc
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    )
    .mockResolvedValueOnce(response([], "other"));
  const view = render(page());
  fixture.household = "other";
  view.rerender(page());
  await screen.findByText(/Add a transaction to start/);
  await act(async () => release(old));
  expect(screen.queryByText("Rent")).toBeNull();
  click("Add transaction");
  change("Transaction name", "Unsaved draft");
  fixture.user = "b";
  view.rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  await screen.findByRole("button", { name: /View Rent, Alex/ });
  fixture.user = "";
  view.rerender(page());
  expect(screen.queryByText("Rent")).toBeNull();
});

it("keeps a loading failure distinct from an empty list and drops data on access loss", async () => {
  fixture.rpc
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(denied);
  render(page());
  await screen.findByText(/Couldn’t refresh/);
  expect(screen.queryByText(/Add a transaction to start/)).toBeNull();
  click("Retry loading");
  fireEvent.click(await loaded());
  fireEvent.focus(window);
  await screen.findByText(/no longer have access/);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Rent")).toBeNull();
});

it("rejects malformed and mismatched snapshots before displaying schedules", () => {
  for (const data of [
    response([], "other").data,
    response([], "home", "b").data,
    response([item, item]).data,
    response([{ ...item, ownerId: "outsider" }]).data,
    response([{ ...item, interval: { unit: "days", every: 0 } }]).data,
    response([{ ...item, start: "2026-02-29" }]).data,
  ]) {
    expect(() => decodeSchedules(data, "home", "a")).toThrow();
  }
});
