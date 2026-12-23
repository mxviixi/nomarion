import {
  HeartPulse,
  Dumbbell,
  House,
  Landmark,
  Map,
  Palette,
  StickyNote,
  type LucideIcon,
} from "lucide-react";

export const APP_IDS = [
  "home",
  "finance",
  "health",
  "fitness",
  "travel",
  "design",
] as const;
export type AppId = (typeof APP_IDS)[number];
export type AppAccent =
  | "home-blue"
  | "finance-green"
  | "health-purple"
  | "fitness-green"
  | "travel-blue"
  | "design-plum";
export type AppDefinition = {
  id: AppId;
  name: string;
  eyebrow: string;
  summary: string;
  description: string;
  icon: LucideIcon;
  accent: AppAccent;
  availability: string;
};

export type LifeOwnership = "personal" | "permissioned" | "household";
export type LifeGroup = "personal" | "plans-home";
export type LifeSpaceDefinition = {
  id: "fitness" | "health" | "finance" | "travel" | "home" | "notes";
  name: string;
  summary: string;
  path: string;
  icon: LucideIcon;
  accent: AppAccent | "notes-terracotta";
  ownership: LifeOwnership;
  group: LifeGroup;
  availability: string;
  today:
    "activity" | "appointments" | "planning" | "trips" | "tasks" | "checklists";
};
export const APPS: AppDefinition[] = [
  {
    id: "home",
    name: "Home",
    eyebrow: "HOUSEHOLD",
    summary: "Organize your home.",
    description: "Keep the place you share organized and cared for.",
    icon: House,
    accent: "home-blue",
    availability: "Maintenance & inventory",
  },
  {
    id: "finance",
    name: "Finance",
    eyebrow: "MONEY",
    summary: "Cash reserves & retirement planning.",
    description: "A shared view for household plans and decisions.",
    icon: Landmark,
    accent: "finance-green",
    availability: "Planning MVP",
  },
  {
    id: "health",
    name: "Health",
    eyebrow: "WELLBEING",
    summary: "Your personal health records.",
    description: "Adult-owned records, shared by permission.",
    icon: HeartPulse,
    accent: "health-purple",
    availability:
      import.meta.env.VITE_HEALTH_ENABLED === "true"
        ? "Private health records"
        : "Coming soon",
  },
  {
    id: "fitness",
    name: "Fitness",
    eyebrow: "MOVEMENT",
    summary: "Plan your week. Build your momentum.",
    description: "Personal workout plans, progress, goals and timers.",
    icon: Dumbbell,
    accent: "fitness-green",
    availability: "Plans & workout tracking",
  },
  {
    id: "travel",
    name: "Travel",
    eyebrow: "JOURNEYS",
    summary: "Plan trips together.",
    description: "Plan trips with your household.",
    icon: Map,
    accent: "travel-blue",
    availability:
      import.meta.env.VITE_TRAVEL_ENABLED === "true"
        ? "Trips & itineraries"
        : "Coming soon",
  },
  {
    id: "design",
    name: "Design",
    eyebrow: "SPACES",
    summary: "Shape your spaces.",
    description: "Collect ideas for the spaces you call home.",
    icon: Palette,
    accent: "design-plum",
    availability: "Coming soon",
  },
];

/**
 * Product directory for Life. This list is deliberately independent of role
 * assignments: app roles may organize legacy navigation, but they do not grant
 * or revoke access to domain records.
 */
export const LIFE_SPACES: LifeSpaceDefinition[] = [
  {
    id: "fitness",
    name: "Fitness",
    summary: "Workouts, goals and progress that belong to you.",
    path: "/apps/fitness",
    icon: Dumbbell,
    accent: "fitness-green",
    ownership: "personal",
    group: "personal",
    availability: "Plans & workout tracking",
    today: "activity",
  },
  {
    id: "health",
    name: "Health",
    summary: "Your adult-owned health record and care schedule.",
    path: "/apps/health",
    icon: HeartPulse,
    accent: "health-purple",
    ownership: "permissioned",
    group: "personal",
    availability:
      import.meta.env.VITE_HEALTH_ENABLED === "true"
        ? "Private health records"
        : "Coming soon",
    today: "appointments",
  },
  {
    id: "finance",
    name: "Finance",
    summary: "Plan cash reserves and long-term goals.",
    path: "/apps/finance",
    icon: Landmark,
    accent: "finance-green",
    ownership: "household",
    group: "plans-home",
    availability: "Planning MVP",
    today: "planning",
  },
  {
    id: "travel",
    name: "Travel",
    summary: "Keep trip ideas and plans together.",
    path: "/apps/travel",
    icon: Map,
    accent: "travel-blue",
    ownership: "household",
    group: "plans-home",
    availability:
      import.meta.env.VITE_TRAVEL_ENABLED === "true"
        ? "Trips & itineraries"
        : "Coming soon",
    today: "trips",
  },
  {
    id: "home",
    name: "Home",
    summary: "Stay ahead of upkeep, supplies and recurring work.",
    path: "/apps/home",
    icon: House,
    accent: "home-blue",
    ownership: "household",
    group: "plans-home",
    availability: "Maintenance & inventory",
    today: "tasks",
  },
  {
    id: "notes",
    name: "Notes",
    summary: "Keep shared details and checklists within reach.",
    path: "/notes",
    icon: StickyNote,
    accent: "notes-terracotta",
    ownership: "household",
    group: "plans-home",
    availability: "Notes & checklists",
    today: "checklists",
  },
];

export function groupLifeSpaces(spaces = LIFE_SPACES) {
  return {
    personal: spaces.filter((space) => space.group === "personal"),
    plansAndHome: spaces.filter((space) => space.group === "plans-home"),
  };
}

export function lifeOwnershipLabel(
  space: LifeSpaceDefinition,
  householdMemberCount: number,
) {
  if (space.ownership === "personal") return "Personal to you";
  if (space.ownership === "permissioned")
    return "Personal · shared only by permission";
  return householdMemberCount > 1
    ? "Household space"
    : "Private for now · ready to share";
}
export function visibleApps(roleAppIds: readonly string[]) {
  const ids = new Set<AppId>(
    roleAppIds.filter((id): id is AppId => APP_IDS.includes(id as AppId)),
  );
  return APPS.filter((a) => ids.has(a.id));
}
export function splitApps(roleAppIds: readonly string[]) {
  const mine = visibleApps(roleAppIds);
  const mineIds = new Set(mine.map((a) => a.id));
  return { mine, other: APPS.filter((a) => !mineIds.has(a.id)) };
}
