import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

const state = vi.hoisted(() => ({
  configured: false,
  loading: true,
  user: null as null | { id: string },
}));
vi.mock("../lib/supabase", () => ({
  get isConfigured() {
    return state.configured;
  },
  supabase: null,
}));
vi.mock("../lib/auth", () => ({ useAuth: () => state }));
afterEach(() => {
  cleanup();
  state.configured = false;
  state.loading = true;
  state.user = null;
});

describe("public information access", () => {
  it.each([
    ["/privacy", "Privacy notice"],
    ["/terms", "Terms of use"],
    ["/support", "How can we help?"],
    ["/delete-account/", "Delete your account"],
  ])(
    "opens %s while configuration is missing and auth is pending",
    (path, title) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toHaveFocus();
      expect(screen.getByLabelText("Draft status")).toHaveTextContent(
        "placeholder",
      );
      expect(
        screen.queryByText("Connect your household."),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "support@nomarion.com" }),
      ).toHaveAttribute("href", "mailto:support@nomarion.com");
    },
  );

  it("allows signed-in navigation between notices without mounting the household shell", () => {
    state.configured = true;
    state.loading = false;
    state.user = { id: "synthetic" };
    render(
      <MemoryRouter initialEntries={["/privacy"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Deletion help" }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Delete your account" }),
    ).toHaveFocus();
    expect(document.title).toBe("Delete your account · Nomarion");
    expect(screen.getByRole("link", { name: "Deletion help" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("does not bypass setup for a private route or a policy-like prefix", () => {
    render(
      <MemoryRouter initialEntries={["/privacy/private"]}>
        <App />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "Connect your household." }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Draft status")).not.toBeInTheDocument();
  });
});
