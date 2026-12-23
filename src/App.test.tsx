import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  status: "loading" as "loading" | "authenticated" | "anonymous",
  user: null as { id: string } | null,
}));

vi.mock("./lib/auth", () => ({
  useAuth: () => ({ ...state, loading: state.status === "loading" }),
}));
vi.mock("./lib/supabase", () => ({ isConfigured: true, supabase: {} }));
vi.mock("./lib/nativeRuntime", () => ({ isConnectedNativeBuild: false }));
vi.mock("./lib/households", () => ({
  HouseholdProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./lib/connectedAgendaReact", () => ({
  ConnectedAgendaProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("./components/Shell", () => ({
  Shell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="app-shell">{children}</div>
  ),
}));
vi.mock("./pages/AuthPage", () => ({
  AuthPage: () => <div>Sign-in page</div>,
  PasswordUpdatePage: () => <div>Password update</div>,
}));
vi.mock("./pages/Dashboard", () => ({
  Dashboard: () => <div>Private dashboard</div>,
  AppPage: () => <div>Private app</div>,
}));
vi.mock("./pages/InvitePage", () => ({
  InvitePage: () => <div>Private invitation</div>,
}));
vi.mock("./lib/publicInformation", () => ({
  publicInformation: [{ path: "/privacy", title: "Privacy" }],
}));
vi.mock("./pages/PublicInformationPage", () => ({
  PublicInformationPage: () => <div>Public privacy page</div>,
}));

import App from "./App";

function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

function renderPath(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Location />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  state.status = "loading";
  state.user = null;
  sessionStorage.clear();
});

describe("application auth boundaries", () => {
  it("keeps the shell mounted without rendering private routes during restoration", () => {
    renderPath("/notes/private-note");
    expect(screen.getByTestId("app-shell")).toBeVisible();
    expect(
      screen.getByLabelText("Restoring your session"),
    ).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Private dashboard")).not.toBeInTheDocument();
    expect(screen.queryByText("Private app")).not.toBeInTheDocument();
  });

  it("preserves an anonymous protected deep link through sign-in", async () => {
    state.status = "anonymous";
    renderPath("/notes/private-note?focus=checklist#item-2");
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/auth"),
    );
    expect(sessionStorage.getItem("nomarion-return-to")).toBe(
      "/notes/private-note?focus=checklist#item-2",
    );
    expect(screen.getByText("Sign-in page")).toBeVisible();
  });

  it("does not redirect auth or invite routes until restoration resolves", () => {
    const auth = renderPath("/auth");
    expect(screen.getByText("Sign-in page")).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent("/auth");
    auth.unmount();

    renderPath("/invite/secret-token");
    expect(screen.getByTestId("app-shell")).toBeVisible();
    expect(screen.queryByText("Private invitation")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("nomarion-return-to")).toBeNull();
  });

  it("keeps public information available while auth restoration is pending", () => {
    renderPath("/privacy");
    expect(screen.getByText("Public privacy page")).toBeVisible();
    expect(screen.queryByTestId("app-shell")).not.toBeInTheDocument();
  });
});
