import type { HomeOccurrence, HomePlan } from "./homeTypes";

export type HomeScheduleFrequency =
  "daily" | "weekly" | "monthly" | "quarterly" | "yearly" | "one-time";

export function homeScheduleFrequency(
  plan: Pick<HomePlan, "repeat_unit" | "repeat_every">,
): HomeScheduleFrequency {
  if (plan.repeat_unit === "none") return "one-time";
  if (plan.repeat_unit === "days") return "daily";
  if (plan.repeat_unit === "weeks") return "weekly";
  if (plan.repeat_unit === "years") return "yearly";
  return plan.repeat_every === 3 ? "quarterly" : "monthly";
}

export function homeToday(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((type) => parts.find((p) => p.type === type)!.value)
    .join("-");
}
export function addHomeDate(
  date: string,
  unit: HomePlan["repeat_unit"],
  count: number,
): string | null {
  if (unit === "none") return null;
  const d = new Date(`${date}T12:00:00Z`);
  if (unit === "days" || unit === "weeks")
    d.setUTCDate(d.getUTCDate() + count * (unit === "weeks" ? 7 : 1));
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + count * (unit === "years" ? 12 : 1));
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}
export function nextHomeDate(
  plan: HomePlan,
  occurrence: HomeOccurrence,
  performed: string,
  skip = false,
): string | null {
  if (plan.repeat_unit === "none") return null;
  if (plan.repeat_mode === "completion")
    return addHomeDate(
      (skip ? occurrence.nominal_date : performed) || performed,
      plan.repeat_unit,
      plan.repeat_every,
    );
  const base = [performed, occurrence.nominal_date || performed].sort().at(-1)!;
  for (let n = 1; n <= 100000; n++) {
    const next = addHomeDate(
      plan.anchor!,
      plan.repeat_unit,
      plan.repeat_every * n,
    )!;
    if (next > base) return next;
  }
  return null;
}
export function homeDateLabel(date: string | null) {
  return date
    ? new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${date}T12:00:00Z`))
    : "Unscheduled";
}
