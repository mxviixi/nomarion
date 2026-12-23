import { Moon, Sun } from "lucide-react";
import { useTheme } from "../lib/theme";

export function ThemeToggle({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  const { theme, toggleTheme } = useTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";
  const label = `Use ${nextTheme} mode`;

  return (
    <button
      type="button"
      className={className}
      onClick={toggleTheme}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
      {!compact && (
        <span>{nextTheme === "light" ? "Light mode" : "Dark mode"}</span>
      )}
    </button>
  );
}
