import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { MemberFinanceWorkspace } from "./MemberFinanceWorkspace";

afterEach(cleanup);
const members = ["Matthew", "Ariel"].map((name) => ({
  household_id: "sample",
  user_id: name,
  is_admin: false,
  joined_at: "",
  profile: { id: name, display_name: name },
}));
it("keeps separate drafts, includes only saved profiles, and updates household totals", async () => {
  render(
    <MemoryRouter>
      <MemberFinanceWorkspace
        householdId="sample"
        householdName="Example"
        currentUserId="Matthew"
        members={members}
        preview
      />
    </MemoryRouter>,
  );
  expect(screen.getByText(/0 of 2 members/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Set up my profile" }));
  expect(
    screen.queryByRole("button", { name: "Apply sample profile" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getAllByLabelText("Your monthly spending")[0]).toHaveAttribute(
    "aria-invalid",
    "false",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to retirement planning" }),
  );
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getAllByLabelText("Your monthly spending")[0]).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getAllByLabelText("Your monthly spending")[0]).toHaveFocus();
  fireEvent.change(screen.getAllByLabelText("Monthly take-home income")[0], {
    target: { value: "6000" },
  });
  fireEvent.change(screen.getAllByLabelText("Your monthly spending")[0], {
    target: { value: "3500" },
  });
  fireEvent.change(screen.getAllByLabelText("Available cash reserves")[0], {
    target: { value: "12000" },
  });
  fireEvent.change(screen.getAllByLabelText("Cash reserve goal")[0], {
    target: { value: "6" },
  });
  expect(screen.getByText("$2,500")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to retirement planning" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Reset to sample numbers" }),
  );
  fireEvent.change(screen.getAllByLabelText("Monthly take-home income")[0], {
    target: { value: "6000" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply sample profile" }));
  fireEvent.click(screen.getByRole("button", { name: /^Ariel$/ }));
  const incomes = screen.getAllByLabelText("Monthly take-home income");
  fireEvent.change(incomes[incomes.length - 1], { target: { value: "5000" } });
  const spending = screen.getAllByLabelText("Your monthly spending");
  fireEvent.change(spending[spending.length - 1], {
    target: { value: "3000" },
  });
  const cash = screen.getAllByLabelText("Available cash reserves");
  fireEvent.change(cash[cash.length - 1], { target: { value: "10000" } });
  const goals = screen.getAllByLabelText("Cash reserve goal");
  fireEvent.change(goals[goals.length - 1], { target: { value: "6" } });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to retirement planning" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Reset to sample numbers" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Apply sample profile" }));
  fireEvent.click(screen.getByRole("button", { name: "Household overview" }));
  expect(screen.getByText(/2 of 2 members/)).toBeInTheDocument();
  const total = screen.getByRole("row", { name: /Household total/ });
  expect(within(total).getByText("$15,500")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Matthew · You" }));
  expect(screen.getAllByLabelText("Monthly take-home income")[0]).toHaveValue(
    "6,000",
  );
});
