import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "./theme";
import { ThemeToggle } from "../components/ThemeToggle";

const native = vi.hoisted(() => ({
  platform: "ios",
  setTheme: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => native.platform },
  registerPlugin: () => ({ setTheme: native.setTheme }),
}));

afterEach(() => {
  cleanup();
  native.setTheme.mockClear();
  native.platform = "ios";
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

it("keeps the native appearance in sync when switching both directions", async () => {
  localStorage.setItem("nomarion-theme", "dark");
  render(
    <ThemeProvider>
      <ThemeToggle compact />
    </ThemeProvider>,
  );
  await waitFor(() =>
    expect(native.setTheme).toHaveBeenLastCalledWith({ theme: "dark" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Use light mode" }));
  await waitFor(() =>
    expect(native.setTheme).toHaveBeenLastCalledWith({ theme: "light" }),
  );
  expect(document.documentElement.dataset.theme).toBe("light");
  fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
  await waitFor(() =>
    expect(native.setTheme).toHaveBeenLastCalledWith({ theme: "dark" }),
  );
  expect(localStorage.getItem("nomarion-theme")).toBe("dark");
});

it("follows live system appearance until explicitly overridden, then can return to system", () => {
  let dark = false;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return dark;
    },
    addEventListener: (_event: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) =>
      listeners.delete(listener),
  }));
  function Choices() {
    const { preference, setPreference } = useTheme();
    return (
      <>
        <span>{preference}</span>
        <ThemeToggle compact />
        <button onClick={() => setPreference("system")}>Follow system</button>
        <button
          onClick={() => {
            dark = !dark;
            listeners.forEach((listener) => listener());
          }}
        >
          Change device appearance
        </button>
      </>
    );
  }
  const { unmount } = render(
    <ThemeProvider>
      <Choices />
    </ThemeProvider>,
  );
  expect(screen.getByText("system")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Change device appearance"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  fireEvent.click(screen.getByRole("button", { name: "Use light mode" }));
  fireEvent.click(screen.getByText("Change device appearance"));
  fireEvent.click(screen.getByText("Change device appearance"));
  expect(document.documentElement.dataset.theme).toBe("light");
  fireEvent.click(screen.getByText("Follow system"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("nomarion-theme")).toBe("system");
  unmount();
  expect(listeners.size).toBe(0);
});

it("keeps web theme switching independent of the native plugin", () => {
  native.platform = "web";
  document.documentElement.dataset.theme = "light";
  render(
    <ThemeProvider>
      <ThemeToggle compact />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(native.setTheme).not.toHaveBeenCalled();
});
