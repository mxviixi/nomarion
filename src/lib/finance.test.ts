import { describe, expect, it } from "vitest";
import { calculatePlan, SAMPLE_PLAN, validatePlan } from "./finance";

describe("household finance model", () => {
  it("keeps cash separate and allocates only remaining cash to reserves", () => {
    const r = calculatePlan(SAMPLE_PLAN);
    expect(r.reserveTarget).toBe(33000);
    expect(r.reserveGap).toBe(9000);
    expect(r.freeCash).toBe(1500);
    expect(r.reserveETA).toBe(6);
    expect(r.points[0].balance).toBe(240000);
    expect(calculatePlan({ ...SAMPLE_PLAN, cash: 100000 }).projected).toBe(
      r.projected,
    );
  });
  it("handles zero real return with month-end contributions", () => {
    const r = calculatePlan({
      ...SAMPLE_PLAN,
      returnRate: 2.5,
      inflation: 2.5,
    });
    expect(r.projected).toBe(240000 + 2500 * 12 * 25);
    expect(r.targets.coast).toBe(r.targets.fire);
  });
  it("uses compound inflation adjustment and discounts the Coast target", () => {
    const r = calculatePlan(SAMPLE_PLAN);
    expect(r.realReturn).toBeCloseTo(1.07 / 1.025 - 1);
    expect(r.targets.fire).toBeCloseTo(66000 / 0.035);
    expect(r.targets.coast * Math.pow(1 + r.realReturn, 25)).toBeCloseTo(
      r.targets.fire,
    );
    expect(r.targets.barista).toBeCloseTo(42000 / 0.035);
  });
  it("does not report Coast reached from a static present-day threshold", () => {
    const p = {
      ...SAMPLE_PLAN,
      investments: 0,
      contribution: 1000,
      returnRate: 10,
      inflation: 0,
    };
    const r = calculatePlan(p);
    expect(r.projected).toBeGreaterThan(r.targets.coast);
    expect(r.projected).toBeLessThan(r.targets.fire);
    expect(r.reached.coast).toBeNull();
  });
  it("handles already reached, zero Barista target, negative returns and unfunded cash flow", () => {
    expect(
      calculatePlan({ ...SAMPLE_PLAN, investments: 5000000 }).reached.fire,
    ).toBe(35);
    const r = calculatePlan({
      ...SAMPLE_PLAN,
      partTimeIncome: 100000,
      income: 1000,
      contribution: 0,
      returnRate: -5,
    });
    expect(r.targets.barista).toBe(0);
    expect(r.reached.barista).toBe(35);
    expect(r.reserveETA).toBeNull();
    expect(r.reached.fire).toBeNull();
    expect(r.projected).toBeLessThan(SAMPLE_PLAN.investments);
  });
  it("validates non-finite inputs, chronological ages, budgets, and rate bounds", () => {
    expect(validatePlan({ ...SAMPLE_PLAN, cash: NaN })).toContain(
      "Available cash",
    );
    expect(validatePlan({ ...SAMPLE_PLAN, retirementAge: 30 })).toContain(
      "after",
    );
    expect(validatePlan({ ...SAMPLE_PLAN, withdrawalRate: 0 })).toContain(
      "withdrawal",
    );
    expect(validatePlan({ ...SAMPLE_PLAN, leanSpending: 100000 })).toContain(
      "Lean budget",
    );
    expect(validatePlan({ ...SAMPLE_PLAN, age: 35.5 })).toContain(
      "whole years",
    );
  });
});
