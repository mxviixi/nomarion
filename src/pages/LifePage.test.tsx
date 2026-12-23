import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { LifeDirectory } from "./LifePage";

afterEach(cleanup);

describe("Life directory", () => {
  it("shows every approved space without depending on app roles", () => {
    render(
      <MemoryRouter>
        <LifeDirectory householdName="Maple" householdMemberCount={2} />
      </MemoryRouter>,
    );
    const personal = screen.getByRole("region", { name: "Personal" });
    expect(
      within(personal).getByRole("link", { name: /Fitness/ }),
    ).toHaveAttribute("href", "/apps/fitness");
    expect(
      within(personal).getByRole("link", { name: /Health/ }),
    ).toHaveAttribute("href", "/apps/health");
    const shared = screen.getByRole("region", { name: "Plans and home" });
    for (const name of ["Finance", "Travel", "Home", "Notes"])
      expect(
        within(shared).getByRole("link", { name: new RegExp(name) }),
      ).toBeInTheDocument();
    expect(screen.getAllByText("Household space")).toHaveLength(4);
  });

  it("explains household-of-one spaces without implying migration later", () => {
    render(
      <MemoryRouter>
        <LifeDirectory householdMemberCount={1} />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(
        "Start privately. These spaces are ready to share if your household grows.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Private for now · ready to share"),
    ).toHaveLength(4);
    expect(
      screen.getByText("Personal · shared only by permission"),
    ).toBeInTheDocument();
  });
});
