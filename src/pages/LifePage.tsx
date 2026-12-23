import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import {
  groupLifeSpaces,
  lifeOwnershipLabel,
  type LifeSpaceDefinition,
} from "../lib/apps";
import { useHouseholds } from "../lib/households";
import { preloadNotes, preloadTravel } from "../lib/routePreload";
import { TodayPanel } from "./Dashboard";

export function LifePage() {
  const { current, members } = useHouseholds();
  return (
    <LifeDirectory
      householdName={current?.name}
      householdMemberCount={Math.max(1, members.length)}
    />
  );
}

export function LifeDirectory({
  householdName,
  householdMemberCount,
}: {
  householdName?: string;
  householdMemberCount: number;
}) {
  const groups = groupLifeSpaces();
  return (
    <main>
      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">YOUR SPACES</p>
          <h1>Life</h1>
          <p>
            Personal records, plans and everyday details in one place
            {householdName ? ` for ${householdName}` : ""}.
          </p>
        </div>
      </header>
      <div className="life-dashboard-layout">
        <div className="life-directory">
          <LifeGroup
            title="Personal"
            description="Fitness stays personal. Health starts private and is shared only with people you choose."
            spaces={groups.personal}
            householdMemberCount={householdMemberCount}
          />
          <LifeGroup
            title="Plans and home"
            description={
              householdMemberCount > 1
                ? "Spaces for the plans, places and details your household coordinates."
                : "Start privately. These spaces are ready to share if your household grows."
            }
            spaces={groups.plansAndHome}
            householdMemberCount={householdMemberCount}
          />
        </div>
        <aside className="life-today-rail" aria-label="Today overview">
          <TodayPanel />
        </aside>
      </div>
    </main>
  );
}

function LifeGroup({
  title,
  description,
  spaces,
  householdMemberCount,
}: {
  title: string;
  description: string;
  spaces: LifeSpaceDefinition[];
  householdMemberCount: number;
}) {
  return (
    <section
      aria-labelledby={`life-${title.toLowerCase().replaceAll(" ", "-")}`}
    >
      <header className="section-heading">
        <h2 id={`life-${title.toLowerCase().replaceAll(" ", "-")}`}>{title}</h2>
        <p>{description}</p>
      </header>
      <div className="app-grid">
        {spaces.map((space) => {
          const Icon = space.icon;
          return (
            <Link
              key={space.id}
              to={space.path}
              className={`app-card ${space.accent}`}
              onPointerEnter={
                space.id === "notes"
                  ? preloadNotes
                  : space.id === "travel"
                    ? preloadTravel
                    : undefined
              }
              onFocus={
                space.id === "notes"
                  ? preloadNotes
                  : space.id === "travel"
                    ? preloadTravel
                    : undefined
              }
            >
              <div>
                <span className="coming-badge">{space.availability}</span>
                <span className="icon-wrap">
                  <Icon />
                </span>
                <h3>{space.name}</h3>
                <p>{space.summary}</p>
                <small>{lifeOwnershipLabel(space, householdMemberCount)}</small>
              </div>
              <span className="open">
                Open <ArrowRight />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
