import { addHomeDate } from "./homeSchedule";

export type Unit = "days" | "weeks" | "months" | "years";
export type Interval = { unit: Unit; every: number } | { unit: "twiceMonthly" };
export const frequencies = {
  Daily: { unit: "days", every: 1 },
  Weekly: { unit: "weeks", every: 1 },
  "Every 2 weeks": { unit: "weeks", every: 2 },
  "Twice monthly": { unit: "twiceMonthly" },
  Monthly: { unit: "months", every: 1 },
  Quarterly: { unit: "months", every: 3 },
  "Every 6 months": { unit: "months", every: 6 },
  Yearly: { unit: "years", every: 1 },
} satisfies Record<string, Interval>;

export const categories = [
  "Housing",
  "Paycheck",
  "Subscriptions",
  "Utilities",
  "Insurance",
  "Transport",
  "Health",
  "Food",
  "Savings",
  "Debt",
  "Freelance",
  "Other",
] as const;
export type Transaction = {
  id: string;
  ownerId?: string;
  version?: number;
  name: string;
  cents: number;
  kind: "Income" | "Expense";
  category: (typeof categories)[number];
  interval: Interval;
  start: string;
  end?: string;
  paused: boolean;
};

export const firstDay = "1900-01-01";
export const lastDay = "2200-12-31";

// Read the dollar and cent digits directly. Never round sub-cent input or
// reinterpret an exponent, sign or malformed thousands separator as currency.
export function parseAmount(value: string): number | null {
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d{0,2}))?$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const whole = (match[1] ?? "0").replaceAll(",", "");
  const cents = Number(whole + (match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= 9_999_999_999 ? cents : null;
}

export function intervalLabel(interval: Interval) {
  if (interval.unit === "twiceMonthly") return "Twice monthly";
  for (const [label, preset] of Object.entries(frequencies)) {
    if (interval.unit === preset.unit && interval.every === preset.every)
      return label;
  }
  return `Every ${interval.every} ${interval.unit}`;
}

export function shift(date: string, unit: Unit, count: number) {
  return addHomeDate(date, unit, count)!;
}

export function monthStart(date: string) {
  return date.slice(0, 7) + "-01";
}

// ISO date keys represent calendar days. Always step from the original anchor
// so a short February doesn't turn a payment on the 31st into one on the 28th.
function nextOccurrence(
  { start, interval }: Pick<Transaction, "start" | "interval">,
  from: string,
): string {
  const earliest = from > start ? from : start;
  if (interval.unit === "twiceMonthly") {
    const first = monthStart(earliest);
    const middle = first.slice(0, 8) + "15";
    return earliest === first
      ? first
      : earliest <= middle
        ? middle
        : shift(first, "months", 1);
  }
  const { unit, every } = interval;
  if (!Number.isInteger(every) || every < 1 || every > 999)
    throw new RangeError(
      "Repeat interval must be a whole number from 1 to 999.",
    );
  if (start >= from) return start;
  if (unit === "weeks" || unit === "days") {
    const days = (Date.parse(from) - Date.parse(start)) / 86400000;
    const step = every * (unit === "weeks" ? 7 : 1);
    return shift(start, "days", Math.ceil(days / step) * step);
  }
  const months =
    (Number(from.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(from.slice(5, 7)) -
    Number(start.slice(5, 7));
  const step = every * (unit === "years" ? 12 : 1);
  const offset = Math.ceil(months / step) * step;
  const candidate = shift(start, "months", offset);
  return candidate < from ? shift(start, "months", offset + step) : candidate;
}

export function nextDate(
  item: Pick<Transaction, "start" | "end" | "interval">,
  from: string,
): string | null {
  const candidate = nextOccurrence(item, from);
  return item.end && candidate > item.end ? null : candidate;
}

export function monthSchedule(items: Transaction[], first: string) {
  const end = shift(first, "months", 1);
  const days = new Map<string, Transaction[]>();
  const totals = {
    Income: { count: 0, cents: 0 },
    Expense: { count: 0, cents: 0 },
  };
  for (const item of items) {
    if (item.paused) continue;
    for (
      let date = nextDate(item, first);
      date !== null && date < end;
      date = nextDate(item, shift(date, "days", 1))
    ) {
      const entries = days.get(date) ?? [];
      entries.push(item);
      days.set(date, entries);
      totals[item.kind].count++;
      totals[item.kind].cents += item.cents;
    }
  }
  return { days, totals };
}

export function sampleTransactions(today: string): Transaction[] {
  function sample(
    name: string,
    category: Transaction["category"],
    cents: number,
    frequency: keyof typeof frequencies,
    offset: number,
    kind: Transaction["kind"] = "Expense",
    paused = false,
  ): Transaction {
    const interval = frequencies[frequency];
    const due = shift(today, "days", offset);
    const start =
      interval.unit === "weeks"
        ? shift(due, "weeks", -interval.every * 12)
        : shift(due, "years", -4);
    return { id: name, name, category, kind, cents, interval, start, paused };
  }
  return [
    sample("Spotify Premium", "Subscriptions", 1199, "Monthly", 0),
    sample("Salary", "Paycheck", 285000, "Every 2 weeks", 1, "Income"),
    sample("Electricity", "Utilities", 12650, "Monthly", 3),
    sample("Gym membership", "Health", 2400, "Weekly", 4),
    sample("Car insurance", "Insurance", 34200, "Quarterly", 6),
    sample("Rent", "Housing", 185000, "Monthly", 9),
    sample("Freelance retainer", "Freelance", 85000, "Monthly", 12, "Income"),
    sample("Internet", "Utilities", 6500, "Monthly", 14),
    sample("Cloud storage", "Subscriptions", 9999, "Yearly", 16),
    sample("Car payment", "Transport", 37500, "Monthly", 18),
    sample("Meal delivery", "Food", 7450, "Weekly", 6, "Expense", true),
  ];
}
