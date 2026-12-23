import { calculatePlan, PATHS, type Plan, type PathId } from "./finance";

export type FinancialProfile = {
  user_id: string;
  plan: Plan;
  updated_at: string;
  version?: number;
};

// Sum outcomes, never ages or rates. Each target retains its owner's assumptions.
export function aggregateProfiles(profiles: FinancialProfile[]) {
  const plans = profiles.map(({ plan }) => plan);
  const results = plans.map(calculatePlan);
  const sum = (key: keyof Plan) =>
    plans.reduce((total, plan) => total + plan[key], 0);
  const spending = sum("spending");
  const cash = sum("cash");
  const reserveTarget = results.reduce(
    (total, result) => total + result.reserveTarget,
    0,
  );
  const freeCash = results.reduce(
    (total, result) => total + result.freeCash,
    0,
  );
  const reserveGap = Math.max(0, reserveTarget - cash);
  return {
    income: sum("income"),
    spending,
    cash,
    investments: sum("investments"),
    contribution: sum("contribution"),
    freeCash,
    reserveTarget,
    reserveGap,
    coverage: spending ? cash / spending : 0,
    reserveETA:
      reserveGap === 0
        ? 0
        : freeCash > 0
          ? Math.ceil(reserveGap / freeCash)
          : null,
    targets: Object.fromEntries(
      PATHS.map(({ id }) => [
        id,
        results.reduce((total, result) => total + result.targets[id], 0),
      ]),
    ) as Record<PathId, number>,
  };
}
