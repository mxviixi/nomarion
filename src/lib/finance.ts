export type Plan = {
  age: number;
  retirementAge: number;
  income: number;
  spending: number;
  cash: number;
  reserveMonths: number;
  investments: number;
  contribution: number;
  retirementSpending: number;
  partTimeIncome: number;
  returnRate: number;
  inflation: number;
  withdrawalRate: number;
  leanSpending: number;
  fatSpending: number;
};
export const SAMPLE_PLAN: Plan = {
  age: 35,
  retirementAge: 60,
  income: 9500,
  spending: 5500,
  cash: 24000,
  reserveMonths: 6,
  investments: 240000,
  contribution: 2500,
  retirementSpending: 66000,
  partTimeIncome: 24000,
  returnRate: 7,
  inflation: 2.5,
  withdrawalRate: 3.5,
  leanSpending: 42000,
  fatSpending: 100000,
};
export type Field = {
  key: keyof Plan;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
};
export const FIELDS: Field[] = [
  {
    key: "age",
    label: "Current planning age",
    min: 18,
    max: 85,
    step: 1,
    unit: "years",
  },
  {
    key: "retirementAge",
    label: "Full retirement age",
    min: 19,
    max: 90,
    step: 1,
    unit: "years",
  },
  {
    key: "income",
    label: "Monthly take-home income",
    min: 0,
    max: 1000000,
    step: 100,
    unit: "$ / mo",
  },
  {
    key: "spending",
    label: "Monthly household spending",
    min: 1,
    max: 1000000,
    step: 100,
    unit: "$ / mo",
  },
  {
    key: "cash",
    label: "Available cash reserves",
    min: 0,
    max: 100000000,
    step: 1000,
    unit: "$",
  },
  {
    key: "reserveMonths",
    label: "Cash reserve goal",
    min: 1,
    max: 24,
    step: 1,
    unit: "months",
  },
  {
    key: "investments",
    label: "Invested retirement assets",
    min: 0,
    max: 100000000,
    step: 1000,
    unit: "$",
  },
  {
    key: "contribution",
    label: "Monthly investment contribution",
    min: 0,
    max: 1000000,
    step: 100,
    unit: "$ / mo",
  },
  {
    key: "retirementSpending",
    label: "Annual retirement budget",
    min: 1,
    max: 10000000,
    step: 1000,
    unit: "$ / yr",
  },
  {
    key: "partTimeIncome",
    label: "Barista annual take-home pay",
    min: 0,
    max: 10000000,
    step: 1000,
    unit: "$ / yr",
  },
  {
    key: "leanSpending",
    label: "Lean annual budget",
    min: 1,
    max: 10000000,
    step: 1000,
    unit: "$ / yr",
  },
  {
    key: "fatSpending",
    label: "Fat annual budget",
    min: 1,
    max: 10000000,
    step: 1000,
    unit: "$ / yr",
  },
  {
    key: "returnRate",
    label: "Nominal annual return",
    min: -10,
    max: 15,
    step: 0.1,
    unit: "%",
  },
  {
    key: "inflation",
    label: "Annual inflation",
    min: 0,
    max: 15,
    step: 0.1,
    unit: "%",
  },
  {
    key: "withdrawalRate",
    label: "Annual withdrawal rate",
    min: 1,
    max: 10,
    step: 0.1,
    unit: "%",
  },
];
export function validatePlan(plan: Plan): string | null {
  for (const f of FIELDS) {
    if (
      !Number.isFinite(plan[f.key]) ||
      plan[f.key] < f.min ||
      plan[f.key] > f.max
    )
      return `${f.label} must be between ${f.min.toLocaleString()} and ${f.max.toLocaleString()}.`;
  }
  if (!Number.isInteger(plan.age) || !Number.isInteger(plan.retirementAge))
    return "Use whole years for planning ages.";
  if (plan.retirementAge <= plan.age)
    return "Full retirement age must be after your current age.";
  if (
    plan.leanSpending > plan.retirementSpending ||
    plan.fatSpending < plan.retirementSpending
  )
    return "Lean budget must be at or below the retirement budget; Fat budget must be at or above it.";
  return null;
}
export type PathId = "fire" | "lean" | "fat" | "coast" | "barista";
export const PATHS: { id: PathId; name: string; description: string }[] = [
  {
    id: "fire",
    name: "FIRE",
    description:
      "Fund your retirement budget with your portfolio. Work becomes optional.",
  },
  {
    id: "coast",
    name: "Coast FIRE",
    description:
      "Stop adding to retirement savings. Work covers living costs while investments grow to your full retirement target.",
  },
  {
    id: "barista",
    name: "Barista FIRE",
    description:
      "Part-time pay covers some spending; your portfolio covers the rest. This simplified target assumes that income continues.",
  },
  {
    id: "lean",
    name: "Lean FIRE",
    description:
      "A smaller retirement budget and a lower portfolio target. Explore the trade-offs of spending less.",
  },
  {
    id: "fat",
    name: "Fat FIRE",
    description:
      "A larger retirement budget with more room for travel, comfort, and flexibility.",
  },
];
export const money = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
export const compactMoney = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
export function calculatePlan(plan: Plan) {
  const error = validatePlan(plan);
  if (error) throw new Error(error);
  const realReturn =
    (1 + plan.returnRate / 100) / (1 + plan.inflation / 100) - 1;
  const monthlyReturn = Math.pow(1 + realReturn, 1 / 12) - 1;
  const target = plan.retirementSpending / (plan.withdrawalRate / 100);
  const targets: Record<PathId, number> = {
    fire: target,
    lean: plan.leanSpending / (plan.withdrawalRate / 100),
    fat: plan.fatSpending / (plan.withdrawalRate / 100),
    coast: target / Math.pow(1 + realReturn, plan.retirementAge - plan.age),
    barista:
      Math.max(0, plan.retirementSpending - plan.partTimeIncome) /
      (plan.withdrawalRate / 100),
  };
  const targetAt = (id: PathId, years: number) =>
    id === "coast"
      ? target /
        Math.pow(
          1 + realReturn,
          Math.max(0, plan.retirementAge - plan.age - years),
        )
      : targets[id];
  let balance = plan.investments;
  const reached: Record<PathId, number | null> = {
    fire: null,
    lean: null,
    fat: null,
    coast: null,
    barista: null,
  };
  const points = [{ age: plan.age, balance }];
  const months = (plan.retirementAge - plan.age) * 12;
  for (let month = 0; month <= months; month++) {
    if (month > 0) balance = balance * (1 + monthlyReturn) + plan.contribution;
    for (const { id } of PATHS) {
      if (reached[id] === null && balance >= targetAt(id, month / 12))
        reached[id] = plan.age + month / 12;
    }
    if (month > 0 && month % 12 === 0)
      points.push({ age: plan.age + month / 12, balance });
  }
  const reserveTarget = plan.spending * plan.reserveMonths;
  const reserveGap = Math.max(0, reserveTarget - plan.cash);
  const freeCash = plan.income - plan.spending - plan.contribution;
  return {
    realReturn,
    targets,
    reached,
    points,
    projected: balance,
    reserveTarget,
    reserveGap,
    freeCash,
    reserveETA:
      reserveGap === 0
        ? 0
        : freeCash > 0
          ? Math.ceil(reserveGap / freeCash)
          : null,
    coverage: plan.cash / plan.spending,
  };
}
