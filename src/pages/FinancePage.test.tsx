import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { FinancePage } from "./FinancePage";

afterEach(cleanup);

describe("finance scenario workspace", () => {
  it("saves an independent snapshot, changes inputs, and restores the scenario", () => {
    render(
      <MemoryRouter>
        <FinancePage householdName="Example" />
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Add temporary comparison" }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Invest \$500 more/ }));
    expect(
      screen.getByLabelText("Monthly investment contribution"),
    ).toHaveValue("3,000");
    fireEvent.click(screen.getByRole("button", { name: "Load comparison" }));
    expect(
      screen.getByLabelText("Monthly investment contribution"),
    ).toHaveValue("2,500");
    fireEvent.click(screen.getByRole("button", { name: "Coast FIRE" }));
    expect(
      screen.getByText("Portfolio needed today to coast"),
    ).toBeInTheDocument();
  });
  it("groups currency entries with commas while keeping them editable", () => {
    render(
      <MemoryRouter>
        <FinancePage householdName="Example" />
      </MemoryRouter>,
    );
    const income = screen.getByLabelText("Monthly take-home income");
    const cash = screen.getByLabelText("Available cash reserves");
    expect(income).toHaveValue("9,500");
    expect(cash).toHaveValue("24,000");
    fireEvent.change(cash, { target: { value: "1,234,567" } });
    expect(cash).toHaveValue("1,234,567");
    expect(screen.getByText("224.5 months")).toBeInTheDocument();
  });
  it("hides projections and prevents saving invalid inputs", () => {
    render(
      <MemoryRouter>
        <FinancePage householdName="Example" />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Monthly household spending"), {
      target: { value: "" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Monthly household spending",
    );
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add temporary comparison" }),
    ).toBeDisabled();
  });
});
