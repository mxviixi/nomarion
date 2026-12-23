import { describe, expect, it } from "vitest";
import { aggregateProfiles } from "./memberFinance";
import { calculatePlan, SAMPLE_PLAN } from "./finance";

describe("household finance rollup", () => {
  it("sums money and individual targets without averaging ages, rates, or reserve goals", () => {
    const second = {
      ...SAMPLE_PLAN,
      age: 42,
      retirementAge: 65,
      reserveMonths: 12,
      withdrawalRate: 5,
      returnRate: 4,
      spending: 3000,
    };
    const result = aggregateProfiles([
      { user_id: "a", plan: SAMPLE_PLAN, updated_at: "" },
      { user_id: "b", plan: second, updated_at: "" },
    ]);
    expect(result.income).toBe(19000);
    expect(result.spending).toBe(8500);
    expect(result.reserveTarget).toBe(5500 * 6 + 3000 * 12);
    expect(result.targets.fire).toBe(
      calculatePlan(SAMPLE_PLAN).targets.fire +
        calculatePlan(second).targets.fire,
    );
    expect(result.targets.coast).toBe(
      calculatePlan(SAMPLE_PLAN).targets.coast +
        calculatePlan(second).targets.coast,
    );
  });
  it("has no sample totals for an empty household", () => {
    expect(aggregateProfiles([])).toMatchObject({
      income: 0,
      cash: 0,
      investments: 0,
      coverage: 0,
      targets: { fire: 0 },
    });
  });
});
