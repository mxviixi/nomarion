import { NavLink } from "react-router-dom";
import { publicInformation } from "../lib/publicInformation";

export function PublicInformationLinks() {
  return (
    <nav className="public-information-links" aria-label="Privacy and support">
      {publicInformation.map((page) => (
        <NavLink key={page.path} to={page.path}>
          {page.label}
        </NavLink>
      ))}
    </nav>
  );
}
