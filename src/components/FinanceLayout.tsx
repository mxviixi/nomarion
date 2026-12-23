import { Repeat2, Users } from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { BrandMark } from "./BrandMark";
import { ThemeToggle } from "./ThemeToggle";

export function FinanceLayout({
  mode = "connected",
}: {
  mode?: "connected" | "preview" | "demo";
}) {
  return (
    <div className={mode === "connected" ? undefined : "finance-preview"}>
      {mode === "preview" && (
        <header className="preview-brand">
          <Link className="logo" to="/">
            <BrandMark className="small" />
            Nomarion
          </Link>
          <span>LOCAL WORKSPACE</span>
          <ThemeToggle compact />
        </header>
      )}
      <header className="finance finance-sections">
        <Link className="back" to="/">
          ← All apps / Finance
        </Link>
        <h1>Finance</h1>
        {mode !== "demo" && (
          <nav aria-label="Finance sections">
            <NavLink to="." end>
              <Users size={17} aria-hidden="true" />
              Profiles
            </NavLink>
            <NavLink to="recurring" end>
              <Repeat2 size={17} aria-hidden="true" />
              Recurring transactions
            </NavLink>
          </nav>
        )}
      </header>
      <Outlet />
    </div>
  );
}
