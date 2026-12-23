import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  act,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import RecurringFinancePreview from "./RecurringFinancePreview";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2028, 1, 29, 23, 59, 59));
  render(
    <MemoryRouter>
      <RecurringFinancePreview />
    </MemoryRouter>,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const openEditor = () => {
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  return within(screen.getByRole("dialog"));
};
const change = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const list = () =>
  within(screen.getByRole("region", { name: "Recurring schedules" }));

it("rolls the current day, calendar totals and next dates forward at local midnight", () => {
  expect(
    list().getByRole("button", { name: /Edit Salary.*Tomorrow/ }),
  ).toBeVisible();
  expect(screen.getByText("February income")).toBeVisible();
  act(() => vi.advanceTimersByTime(1100));
  expect(screen.getByText("March income")).toBeVisible();
  expect(
    list().getByRole("button", { name: /Edit Salary.*Today/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: /March 1, 2028,/ }),
  ).toHaveAttribute("aria-current", "date");
});

it("keeps a deliberately selected month open at midnight", () => {
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  act(() => vi.advanceTimersByTime(1100));
  expect(screen.getByText("January income")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(screen.getByText("March income")).toBeVisible();
});

it("retains custom interval drafts and blocks invalid amounts, intervals and date ranges", () => {
  const editor = openEditor();
  const submit = () =>
    fireEvent.click(editor.getByRole("button", { name: "Add transaction" }));
  change(editor.getByLabelText("Transaction name"), "Rent");
  const amount = editor.getByLabelText("Amount (USD)");
  change(amount, "1e5");
  submit();
  expect(amount).toHaveFocus();
  expect(editor.getByRole("alert")).toHaveTextContent("decimal places");
  change(amount, "1,245.50");
  const repeats = editor.getByRole("combobox", { name: "Repeats" });
  change(repeats, "Custom");
  change(editor.getByLabelText("Every"), "0");
  submit();
  expect(editor.getByLabelText("Every")).toHaveFocus();
  change(editor.getByLabelText("Every"), "7");
  change(editor.getByRole("combobox", { name: "Unit" }), "weeks");
  change(repeats, "Monthly");
  change(repeats, "Custom");
  expect(editor.getByLabelText("Every")).toHaveValue("7");
  expect(editor.getByRole("combobox", { name: "Unit" })).toHaveValue("weeks");
  fireEvent.click(editor.getByLabelText("Set an end date"));
  const end = editor.getByLabelText(/End date/);
  change(end, "2028-02-28");
  submit();
  expect(end).toHaveFocus();
  change(end, "2028-02-29");
  change(repeats, "Twice monthly");
  submit();
  expect(editor.getByRole("alert")).toHaveTextContent("1st or 15th");
  change(repeats, "Custom");
  submit();
  expect(
    list().getByRole("button", { name: /Edit Rent.*Every 7 weeks/ }),
  ).toHaveTextContent("−$1,245.50");
});

it("marks a finished series as ended and preserves its original scheduled total", () => {
  const editor = openEditor();
  change(editor.getByLabelText("Transaction name"), "Old installment");
  change(editor.getByLabelText("Amount (USD)"), "10.25");
  change(editor.getByRole("combobox", { name: "Repeats" }), "Daily");
  change(editor.getByLabelText("Start date"), "2020-01-01");
  fireEvent.click(editor.getByLabelText("Set an end date"));
  change(editor.getByLabelText(/End date/), "2020-01-02");
  fireEvent.click(editor.getByRole("button", { name: "Add transaction" }));
  expect(
    list().getByRole("button", { name: /Edit Old installment/ }),
  ).toHaveTextContent("Ended");
  const totals = within(
    screen.getByRole("region", { name: "Scheduled monthly totals" }),
  );
  expect(totals.getByText("$20.50")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(totals.queryByText("$20.50")).toBeNull();
});

it("preserves the editor draft when cancelling deletion and only removes a confirmed schedule", () => {
  const salary = () => list().queryByRole("button", { name: /Edit Salary/ });
  fireEvent.click(salary()!);
  const editor = within(screen.getByRole("dialog"));
  const amount = editor.getByLabelText("Amount (USD)");
  change(amount, "40");
  const remove = () =>
    fireEvent.click(editor.getByRole("button", { name: "Delete transaction" }));
  remove();
  fireEvent.click(editor.getByRole("button", { name: "Keep transaction" }));
  expect(
    editor.getByRole("button", { name: "Delete transaction" }),
  ).toHaveFocus();
  expect(amount).toHaveValue("40");
  expect(salary()).toHaveTextContent("$2,850.00");
  remove();
  fireEvent.click(editor.getByRole("button", { name: "Delete" }));
  expect(salary()).toBeNull();
});
