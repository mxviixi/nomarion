import { supabase } from "./supabase";

export type FitnessKind = "plan" | "workout" | "goal";
export type FitnessValues = {
  kind: FitnessKind;
  title: string;
  date: string;
  minutes: number;
  details: string;
  target: number;
  current: number;
  unit: string;
  source_plan: string | null;
};
export type FitnessEntry = FitnessValues & { id: string; version: number };
export type FitnessService = {
  load(household: string): Promise<FitnessEntry[]>;
  save(household: string, entry: FitnessEntry): Promise<FitnessEntry>;
  remove(household: string, entry: FitnessEntry): Promise<void>;
};
export const fitnessService: FitnessService = {
  async load(household) {
    if (!supabase) throw new Error("Fitness is not connected.");
    const entries: FitnessEntry[] = [];
    // Supabase caps each response; read all pages so older history stays visible.
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase
        .from("fitness_entries")
        .select(
          "id,version,kind,title,date,minutes,details,target,current,unit,source_plan",
        )
        .eq("household_id", household)
        .order("id")
        .range(offset, offset + 499);
      if (error) throw error;
      entries.push(...(data as FitnessEntry[]));
      if (data.length < 500) return entries;
    }
  },
  async save(household, entry) {
    if (!supabase) throw new Error("Fitness is not connected.");
    const { id, version, ...value } = entry;
    const { data, error } = await supabase.rpc("save_fitness_entry", {
      p_household: household,
      p_id: id,
      p_version: version,
      p_value: value,
    });
    if (error) throw error;
    return data as FitnessEntry;
  },
  async remove(household, entry) {
    if (!supabase) throw new Error("Fitness is not connected.");
    const { error } = await supabase.rpc("delete_fitness_entry", {
      p_household: household,
      p_id: entry.id,
      p_version: entry.version,
    });
    if (error) throw error;
  },
};
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return localDate(value);
}
export function weekStart(date: string): string {
  return addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
}
export function displayDate(
  date: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, options);
}
export function newEntry(kind: FitnessKind, date = localDate()): FitnessEntry {
  return {
    id: crypto.randomUUID(),
    version: 0,
    kind,
    title: "",
    date,
    minutes: 30,
    details: "",
    target: 10,
    current: 0,
    unit: "workouts",
    source_plan: null,
  };
}
export function fitnessError(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Please try again.";
  if (/conflict/i.test(message))
    return "This record changed elsewhere. Your edits are still here. Recover the latest version to review and save your changes.";
  return `Could not save or load Fitness. ${message}`;
}
export function createFitnessPreview(): FitnessService {
  let entries: FitnessEntry[] = [];
  return {
    async load() {
      return structuredClone(entries);
    },
    async save(_, entry) {
      const saved = { ...entry, version: entry.version + 1 };
      entries = [...entries.filter((item) => item.id !== saved.id), saved];
      return structuredClone(saved);
    },
    async remove(_, entry) {
      entries = entries.filter((item) => item.id !== entry.id);
    },
  };
}
export type IntervalSettings = { work: number; rest: number; rounds: number };
export function intervalState(elapsed: number, settings: IntervalSettings) {
  const { work, rest, rounds } = settings;
  const total = rounds * work + (rounds - 1) * rest;
  if (elapsed >= total)
    return { phase: "Complete", round: rounds, remaining: 0, total };
  const round = Math.floor(elapsed / (work + rest));
  const position = elapsed - round * (work + rest);
  return {
    phase: position < work ? "Work" : "Rest",
    round: round + 1,
    remaining: Math.ceil(
      position < work ? work - position : work + rest - position,
    ),
    total,
  };
}
export function clockText(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function workoutFromPlan(plan: FitnessEntry): FitnessEntry {
  return {
    ...newEntry("workout", plan.date < localDate() ? plan.date : localDate()),
    title: plan.title,
    minutes: plan.minutes,
    details: plan.details,
    source_plan: plan.id,
  };
}
export function repeatWorkout(entry: FitnessEntry): FitnessEntry {
  return {
    ...newEntry("plan"),
    title: entry.title,
    minutes: entry.minutes,
    details: entry.details,
  };
}
