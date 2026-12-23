import { describe, expect, it } from "vitest";
import {
  frequencies,
  monthSchedule,
  nextDate,
  parseAmount,
  type Transaction,
} from "./recurringFinance";

const item: Transaction = {
  id: "test",
  name: "Example",
  category: "Other",
  kind: "Expense",
  cents: 1999,
  interval: frequencies.Monthly,
  start: "2025-01-31",
  paused: false,
};

describe("recurring Finance preview", () => {
  it("includes the start date, clamps to month end and retains the original day", () => {
    expect(nextDate(item, "2024-01-01")).toBe(item.start);
    expect(nextDate(item, item.start)).toBe(item.start);
    expect(nextDate(item, "2025-02-01")).toBe("2025-02-28");
    expect(nextDate(item, "2025-03-01")).toBe("2025-03-31");
    expect(
      nextDate({ ...item, interval: frequencies.Quarterly }, "2025-05-01"),
    ).toBe("2025-07-31");
  });

  it("returns to leap day for annual schedules", () => {
    const leap = { start: "2024-02-29", interval: frequencies.Yearly };
    expect(nextDate(leap, "2025-01-01")).toBe("2025-02-28");
    expect(nextDate(leap, "2027-03-01")).toBe("2028-02-29");
  });

  it("distinguishes twice monthly and every two weeks, even across daylight saving changes", () => {
    const paycheck: Transaction = {
      ...item,
      start: "2026-03-01",
      kind: "Income",
      interval: frequencies["Every 2 weeks"],
    };
    const twice = {
      ...item,
      start: "2026-02-02",
      interval: frequencies["Twice monthly"],
    };
    const { days, totals } = monthSchedule([paycheck, twice], "2026-03-01");
    expect(totals).toEqual({
      Income: { count: 3, cents: 5997 },
      Expense: { count: 2, cents: 3998 },
    });
    expect(days.get("2026-03-15")).toEqual([paycheck, twice]);
    expect(days.get("2026-03-29")).toEqual([paycheck]);
    expect(nextDate(twice, "2026-02-01")).toBe("2026-02-15");
    expect(nextDate(twice, "2026-02-16")).toBe("2026-03-01");
  });

  it("counts every active occurrence in the month and skips paused and future schedules", () => {
    const daily = { ...item, start: "2001-01-01", interval: frequencies.Daily };
    const { days, totals } = monthSchedule(
      [item, daily, { ...daily, paused: true }],
      "2024-02-01",
    );
    expect(totals.Expense).toEqual({ count: 29, cents: 29 * 1999 });
    expect(days.size).toBe(29);
    expect(days.has("2024-03-01")).toBe(false);
  });

  it("advances custom schedules in multiples of the original interval", () => {
    expect(
      nextDate(
        { ...item, interval: { unit: "days", every: 10 } },
        "2025-02-11",
      ),
    ).toBe("2025-02-20");
    expect(
      nextDate(
        { ...item, interval: { unit: "months", every: 5 } },
        "2025-07-01",
      ),
    ).toBe("2025-11-30");
  });
});

describe("recurring schedule boundaries", () => {
  it("counts an occurrence on the end date, including a clamped month end", () => {
    const limited = { ...item, end: "2025-02-28" };
    expect(nextDate(limited, "2025-02-28")).toBe("2025-02-28");
    expect(nextDate(limited, "2025-03-01")).toBeNull();
    expect(monthSchedule([limited], "2025-02-01").totals.Expense.cents).toBe(
      1999,
    );
    expect(monthSchedule([limited], "2025-03-01").days.size).toBe(0);
  });
  it("stops before an out-of-range occurrence even when the last payment precedes the end date", () => {
    const limited = {
      ...item,
      interval: frequencies["Twice monthly"],
      end: "2025-02-14",
    };
    expect(nextDate(limited, "2025-02-02")).toBeNull();
    expect([...monthSchedule([limited], "2025-02-01").days.keys()]).toEqual([
      "2025-02-01",
    ]);
    expect(
      nextDate({ ...limited, end: limited.start }, limited.start),
    ).toBeNull();
  });
  it("rejects invalid intervals before attempting to step through a month", () => {
    for (const every of [0, -1, 1.5, NaN, 1000]) {
      expect(() =>
        monthSchedule(
          [{ ...item, interval: { every, unit: "months" } }],
          "2025-01-01",
        ),
      ).toThrow(RangeError);
    }
  });
  it("parses dollar amounts exactly to cents and rejects ambiguous or invalid values", () => {
    expect(parseAmount("1,200.05")).toBe(120005);
    expect(parseAmount(".01")).toBe(1);
    expect(parseAmount(" 99999999.99 ")).toBe(9999999999);
    expect(parseAmount("0.3")).toBe(30);
    for (const value of [
      "",
      "0",
      ".",
      "-10",
      "3.005",
      "1e5",
      "1,2",
      "10,00.01",
      "100000000",
      "NaN",
      "Infinity",
    ]) {
      expect(parseAmount(value)).toBeNull();
    }
  });
});
