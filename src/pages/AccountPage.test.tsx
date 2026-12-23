import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountPage } from "./AccountPage";

const mocks = vi.hoisted(() => ({
  current: { id: "house-a", name: "House A" } as { id: string; name: string } | null,
  getPreference: vi.fn(),
  setPreference: vi.fn(),
  getCapabilities: vi.fn(),
}));

vi.mock("../lib/households", () => ({
  useHouseholds: () => ({ current: mocks.current, setCurrentId: vi.fn() }),
}));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { email: "member@example.com" } }) }));
vi.mock("../lib/supabase", () => ({ supabase: { rpc: vi.fn(), auth: { signInWithPassword: vi.fn(), signOut: vi.fn() } } }));
vi.mock("../lib/ai/client", () => ({
  getAIActionPreference: mocks.getPreference,
  setAIActionPreference: mocks.setPreference,
  getAIActionCapabilities: mocks.getCapabilities,
}));
vi.mock("../components/PublicInformationLinks", () => ({ PublicInformationLinks: () => null }));

describe("Account Luna action preference", () => {
  beforeEach(() => {
    mocks.current = { id: "house-a", name: "House A" };
    mocks.getCapabilities.mockResolvedValue({ automaticActionsEnabled: true });
    mocks.getPreference.mockResolvedValue({ confirmRoutine: false });
    mocks.setPreference.mockResolvedValue({ confirmRoutine: true });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("loads and persists the household's false confirmation preference", async () => {
    render(<MemoryRouter><AccountPage /></MemoryRouter>);
    const toggle = await screen.findByRole("checkbox", { name: /Confirm before making routine changes/ });
    await waitFor(() => expect(toggle).not.toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.setPreference).toHaveBeenCalledWith("house-a", true));
    expect(toggle).toBeChecked();
  });

  it("ignores a late save after switching households", async () => {
    let resolveSave!: (value: { confirmRoutine: boolean }) => void;
    mocks.getPreference.mockImplementation(async (id: string) => ({ confirmRoutine: id === "house-b" }));
    mocks.setPreference.mockReturnValue(new Promise((resolve) => { resolveSave = resolve; }));
    const view = render(<MemoryRouter><AccountPage /></MemoryRouter>);
    const toggle = await screen.findByRole("checkbox", { name: /Confirm before making routine changes/ });
    await waitFor(() => expect(toggle).not.toBeChecked());
    fireEvent.click(toggle);
    mocks.current = { id: "house-b", name: "House B" };
    view.rerender(<MemoryRouter><AccountPage /></MemoryRouter>);
    await waitFor(() => expect(toggle).toBeChecked());
    resolveSave({ confirmRoutine: false });
    await Promise.resolve();
    expect(toggle).toBeChecked();
  });
});
