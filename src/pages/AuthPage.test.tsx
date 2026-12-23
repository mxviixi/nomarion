import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthPage } from "./AuthPage";

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ supabase: { auth } }));
vi.mock("../components/BrandMark", () => ({ BrandMark: () => null }));
vi.mock("../components/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("../components/PublicInformationLinks", () => ({
  PublicInformationLinks: () => null,
}));

function renderSignIn() {
  render(
    <MemoryRouter>
      <AuthPage />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "member@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "not-a-real-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("account sign in", () => {
  afterEach(cleanup);

  beforeEach(() => {
    sessionStorage.clear();
    auth.signInWithPassword.mockReset();
  });

  it("submits existing-account credentials and restores the action after an auth error", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { message: "Invalid login credentials" },
    });

    renderSignIn();

    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "member@example.com",
      password: "not-a-real-password",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Invalid login credentials",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("surfaces a connection failure instead of leaving sign in busy", async () => {
    auth.signInWithPassword.mockRejectedValue(new TypeError("Failed to fetch"));

    renderSignIn();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Sign-in could not be completed. Check your connection and try again.",
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled(),
    );
  });
});
