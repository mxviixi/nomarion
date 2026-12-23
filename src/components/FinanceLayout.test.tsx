import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { FinanceLayout } from "./FinanceLayout";

afterEach(cleanup);

it.each(["/apps/finance", "/local/finance"])(
  "keeps the current section and keyboard focus when switching from %s/recurring",
  (base) => {
    render(
      <MemoryRouter initialEntries={[`${base}/recurring`]}>
        <Routes>
          <Route
            path={base}
            element={
              <FinanceLayout
                mode={base.startsWith("/local") ? "preview" : "connected"}
              />
            }
          >
            <Route index element={<p>Profile picker</p>} />
            <Route path="recurring" element={<p>Schedule scope</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    const sections = within(
      screen.getByRole("navigation", { name: "Finance sections" }),
    );
    const profiles = sections.getByRole("link", { name: "Profiles" });
    const recurring = sections.getByRole("link", {
      name: "Recurring transactions",
    });
    expect(profiles).toHaveAttribute("href", base);
    expect(profiles).not.toHaveAttribute("aria-current");
    expect(recurring).toHaveAttribute("aria-current", "page");
    profiles.focus();
    fireEvent.click(profiles);
    expect(screen.getByText("Profile picker")).toBeVisible();
    expect(profiles).toHaveFocus();
    expect(profiles).toHaveAttribute("aria-current", "page");
    expect(recurring).not.toHaveAttribute("aria-current");
    fireEvent.click(recurring);
    expect(screen.getByText("Schedule scope")).toBeVisible();
    expect(recurring).toHaveAttribute("aria-current", "page");
  },
);

it("omits section links in the profile-only iOS demo", () => {
  render(
    <MemoryRouter>
      <FinanceLayout mode="demo" />
    </MemoryRouter>,
  );
  expect(screen.getByRole("heading", { name: "Finance" })).toBeVisible();
  expect(
    screen.queryByRole("navigation", { name: "Finance sections" }),
  ).toBeNull();
});
