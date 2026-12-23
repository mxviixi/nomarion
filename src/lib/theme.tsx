import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const nativeTheme = registerPlugin<{
  setTheme(options: { theme: Theme }): Promise<void>;
}>("NomarionTheme");

type ThemeContextValue = {
  theme: Theme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  preference: "system",
  setPreference: () => {},
  toggleTheme: () => {},
});

function initialPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem("nomarion-theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Appearance remains usable when browser storage is unavailable.
  }
  return "system";
}

function systemTheme(): Theme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] =
    useState<ThemePreference>(initialPreference);
  const [system, setSystem] = useState<Theme>(systemTheme);
  const theme = preference === "system" ? system : preference;

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const update = () => setSystem(media.matches ? "dark" : "light");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem("nomarion-theme", preference);
    } catch {
      // Keep the chosen appearance for this session if storage is blocked.
    }

    const themeColor = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    themeColor?.setAttribute(
      "content",
      theme === "dark" ? "#15171b" : "#f7f8fa",
    );
    if (Capacitor.getPlatform() === "ios") {
      void nativeTheme.setTheme({ theme }).catch(() => {
        console.warn("Could not synchronize the native app theme.");
      });
    }
  }, [theme, preference]);

  const value = useMemo(
    () => ({
      theme,
      preference,
      setPreference,
      toggleTheme: () => setPreference(theme === "dark" ? "light" : "dark"),
    }),
    [theme, preference],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
