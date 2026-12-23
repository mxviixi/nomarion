import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { FinancePage } from "../pages/FinancePage";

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
  vi.restoreAllMocks();
});
const launch = () => {
  render(
    <MemoryRouter>
      <FinancePage householdName="Example" />
    </MemoryRouter>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Guide me step by step" }),
  );
  return within(screen.getByRole("dialog"));
};
describe("guided finance planning", () => {
  it("keeps edits isolated until the review is applied", () => {
    const guide = launch();
    fireEvent.click(
      guide.getByRole("button", { name: "Walk through my current numbers" }),
    );
    fireEvent.change(guide.getByLabelText(/How much lands/), {
      target: { value: "12000" },
    });
    expect(screen.getByLabelText("Monthly take-home income")).toHaveValue(
      "9,500",
    );
    for (let i = 0; i < 5; i++)
      fireEvent.click(guide.getByRole("button", { name: "Continue" }));
    expect(guide.getByText("$4,000 left per month")).toBeInTheDocument();
    fireEvent.click(guide.getByRole("button", { name: "Apply my plan" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Monthly take-home income")).toHaveValue(
      "12,000",
    );
  });
  it("starts with blank personal inputs and prevents continuing without an estimate", () => {
    const guide = launch();
    fireEvent.click(
      guide.getByRole("button", { name: "Start with my own numbers" }),
    );
    const income = guide.getByLabelText(/How much lands/);
    expect(income).toHaveValue("");
    fireEvent.click(guide.getByRole("button", { name: "Continue" }));
    expect(income).toHaveFocus();
    expect(income).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(income, { target: { value: "8,000" } });
    fireEvent.change(guide.getByLabelText(/How much does everyday life/), {
      target: { value: "5000" },
    });
    fireEvent.click(guide.getByRole("button", { name: "Continue" }));
    fireEvent.click(guide.getByRole("button", { name: "Back" }));
    expect(guide.getByLabelText(/How much lands/)).toHaveValue("8,000");
    fireEvent.click(
      guide.getByRole("button", {
        name: "Exit guide without applying changes",
      }),
    );
    expect(screen.getByLabelText("Monthly take-home income")).toHaveValue(
      "9,500",
    );
  });
});
