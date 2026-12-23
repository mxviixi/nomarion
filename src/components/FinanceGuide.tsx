import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Compass, Info, X } from "lucide-react";
import {
  calculatePlan,
  FIELDS,
  money,
  PATHS,
  SAMPLE_PLAN,
  validatePlan,
  type Plan,
  type PathId,
} from "../lib/finance";

type GuideDraft = Record<keyof Plan, string>;
const toDraft = (plan: Plan): GuideDraft =>
  Object.fromEntries(
    Object.entries(plan).map(([key, value]) => [
      key,
      Number.isFinite(value) ? String(value) : "",
    ]),
  ) as GuideDraft;
const steps = [
  {
    label: "Welcome",
    title: "You don’t need to be good at finance.",
    intro:
      "You just need a starting point. We’ll turn a few everyday numbers into a picture of today—and a possibility for tomorrow.",
    fields: [],
  },
  {
    label: "Everyday money",
    title: "What comes in, and what goes out?",
    intro:
      "Start with one typical month for your whole household. A reasonable estimate is enough for a first draft.",
    fields: ["income", "spending"],
  },
  {
    label: "Your cushion",
    title: "Give the unexpected somewhere to land.",
    intro:
      "A cash cushion is accessible money for a surprise bill or a break in income. It stays separate from retirement investments.",
    fields: ["cash", "reserveMonths"],
  },
  {
    label: "Retirement basics",
    title: "Let’s give your future a starting point.",
    intro:
      "Retirement means having another way to cover your living costs when you stop working. Here, we explore money invested for that future.",
    fields: ["age", "retirementAge", "investments", "contribution"],
  },
  {
    label: "Your kind of freedom",
    title: "What would more freedom look like?",
    intro:
      "FIRE stands for financial independence, retire early: enough invested money to help make work optional. Choose an idea to explore—you aren’t committing to it.",
    fields: [
      "retirementSpending",
      "leanSpending",
      "fatSpending",
      "partTimeIncome",
    ],
  },
  {
    label: "How the estimate works",
    title: "Three assumptions. No crystal ball.",
    intro:
      "These numbers shape the estimate. You can keep the starting values for a first exploration, but they are assumptions—not promises or personalized recommendations.",
    fields: ["returnRate", "inflation", "withdrawalRate"],
  },
  {
    label: "Your first plan",
    title: "Here’s what your numbers are telling us.",
    intro:
      "These are calculated results. To change them, go back and adjust the numbers that feed them.",
    fields: [],
  },
] satisfies {
  label: string;
  title: string;
  intro: string;
  fields: (keyof Plan)[];
}[];

const explanations: Record<
  keyof Plan,
  { question: string; help: string; example: string }
> = {
  income: {
    question: "How much lands in your household’s bank accounts each month?",
    help: "Use take-home pay after taxes and payroll deductions, plus other regular income. Add everyone’s amounts together.",
    example:
      "Paid every two weeks? Multiply one paycheck by 26, then divide by 12. Find it on a pay stub or bank statement.",
  },
  spending: {
    question: "How much does everyday life cost each month?",
    help: "Include housing, food, bills, transport, debt payments, and fun. Add annual expenses divided by 12. Leave out savings transfers and the investments you’ll enter next.",
    example:
      "Look at a few recent bank or card statements. Avoid counting the same purchase and its credit-card payment twice.",
  },
  cash: {
    question: "How much cash could you use for an unexpected expense?",
    help: "Count accessible savings and checking money left after upcoming bills. Exclude investments, your home’s value, and money already reserved for a planned purchase.",
    example: "No cushion yet? Enter 0. That gives us a useful starting point.",
  },
  reserveMonths: {
    question: "How many months of expenses would you like in reserve?",
    help: "This is your goal, not a rule. More months means a bigger cushion and more time to build it. Think about income stability and the people depending on you.",
    example:
      "A 6-month goal at $4,000 of monthly spending means a $24,000 cash target. The starting goal is only an illustration.",
  },
  age: {
    question: "What age should this plan start from?",
    help: "Use your current age as the household’s planning reference. This first version uses one timeline for the whole household.",
    example:
      "If you and a partner are different ages, pick one reference age and use that same person for the retirement age below.",
  },
  retirementAge: {
    question: "At what age would you like to be fully retired?",
    help: "Choose a future age for the same person. This sets how long the model grows investments and adds contributions.",
    example:
      "It’s a planning goal, not a deadline. You can adjust it and see what changes.",
  },
  investments: {
    question: "How much is already invested for retirement?",
    help: "Add current balances in retirement accounts and other investments intended for retirement. Keep cash reserves and your home’s value out of this total.",
    example:
      "Look at account balances, not what you originally paid in. Starting from scratch? Enter 0.",
  },
  contribution: {
    question: "How much of your take-home pay can you invest each month?",
    help: "This amount comes out of the income you entered. We’ll check what is left after spending and investing.",
    example:
      "This simple cash-flow model excludes payroll contributions already deducted from take-home pay and employer matches. Existing retirement balances still count above.",
  },
  retirementSpending: {
    question: "What yearly budget would cover life in full retirement?",
    help: "Use today’s prices, including healthcare, taxes, and occasional big expenses. This is a yearly amount, unlike the monthly spending earlier.",
    example:
      "Start by multiplying monthly spending by 12, then consider costs that may increase or end. The shortcut below is only a starting estimate.",
  },
  leanSpending: {
    question: "What yearly budget would a simpler lifestyle need?",
    help: "Lean FIRE explores living on less. Keep this at or below your full retirement budget.",
    example:
      "Think about actual spending you would be comfortable giving up, rather than choosing a low number just to retire sooner.",
  },
  fatSpending: {
    question: "What yearly budget would allow more flexibility?",
    help: "Fat FIRE explores a larger budget. Keep this at or above your full retirement budget.",
    example:
      "Consider extra travel, hobbies, or more room for unexpected costs.",
  },
  partTimeIncome: {
    question: "How much could part-time work bring home each year?",
    help: "Barista FIRE uses part-time pay to cover some living costs. Investments cover the remainder.",
    example:
      "This model assumes that pay continues indefinitely. It does not yet calculate what happens when the part-time job ends.",
  },
  returnRate: {
    question: "How much annual investment growth should we assume?",
    help: "This is growth before inflation. Real investments can fall in value; a steady growth line is only a simplified scenario.",
    example:
      "A 7% assumption means $100 becomes $107 after one year before inflation, with no added contributions. It does not mean every year earns 7%.",
  },
  inflation: {
    question: "How much might prices rise each year?",
    help: "Inflation means the same money buys less over time. We subtract its effect so the results are shown in today’s purchasing power.",
    example:
      "At 2.5% inflation, something costing $100 today would cost about $102.50 next year. The actual rate will vary.",
  },
  withdrawalRate: {
    question: "What share of investments would fund a year of retirement?",
    help: "A lower assumed withdrawal rate creates a larger portfolio target. This is how we estimate the target; we don’t simulate spending down the portfolio after retirement.",
    example:
      "At 3.5%, a $1,000,000 portfolio corresponds to $35,000 of annual spending. This does not guarantee the money lasts.",
  },
};

export function FinanceGuide({
  initialPlan,
  initialPath,
  onClose,
  onApply,
}: {
  initialPlan: Plan;
  initialPath: PathId;
  onClose: () => void;
  onApply: (plan: Plan, path: PathId) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<GuideDraft>(() => toDraft(initialPlan));
  const [path, setPath] = useState(initialPath);
  const [attempted, setAttempted] = useState(false);
  const [usingCurrent, setUsingCurrent] = useState(true);
  const [estimateMessage, setEstimateMessage] = useState("");
  const current = steps[step];
  const plan = Object.fromEntries(
    Object.entries(draft).map(([key, value]) => [
      key,
      value.trim() ? Number(value) : NaN,
    ]),
  ) as Plan;
  const fieldError = (key: keyof Plan) => {
    const field = FIELDS.find((f) => f.key === key)!;
    if (!draft[key].trim())
      return "Enter an estimate to continue. Zero is okay where applicable.";
    if (
      !Number.isFinite(plan[key]) ||
      plan[key] < field.min ||
      plan[key] > field.max
    )
      return `Use a number from ${field.min.toLocaleString()} to ${field.max.toLocaleString()}.`;
    if (
      (key === "age" || key === "retirementAge") &&
      !Number.isInteger(plan[key])
    )
      return "Use a whole number of years.";
    if (key === "retirementAge" && plan.retirementAge <= plan.age)
      return "Choose an age after your current planning age.";
    if (key === "leanSpending" && plan.leanSpending > plan.retirementSpending)
      return "Use a budget at or below your full retirement budget.";
    if (key === "fatSpending" && plan.fatSpending < plan.retirementSpending)
      return "Use a budget at or above your full retirement budget.";
    return null;
  };
  const invalidKey = current.fields.find((key) => fieldError(key));
  const fullError = validatePlan(plan);
  const result = fullError ? null : calculatePlan(plan);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
    dialog.current?.scrollTo?.(0, 0);
  }, [step]);
  const go = (next: number) => {
    setAttempted(false);
    setEstimateMessage("");
    setStep(next);
  };
  const startFresh = () => {
    const next = toDraft(SAMPLE_PLAN);
    for (const key of [
      "income",
      "spending",
      "cash",
      "age",
      "retirementAge",
      "investments",
      "contribution",
      "retirementSpending",
      "leanSpending",
      "fatSpending",
      "partTimeIncome",
    ] as const)
      next[key] = "";
    setDraft(next);
    setUsingCurrent(false);
    go(1);
  };
  return (
    <dialog
      ref={dialog}
      className="finance finance-wizard"
      aria-labelledby="finance-guide-title"
      onCancel={onClose}
    >
      <div className="wizard-top">
        <span>
          <Compass size={18} /> Your first financial plan
        </span>
        <button
          type="button"
          className="finance-icon-button"
          aria-label="Exit guide without applying changes"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      <div className="wizard-progress">
        <span>
          Step {step + 1} of {steps.length} · {current.label}
        </span>
        <span>About 5–10 minutes</span>
        <progress
          aria-label="Guide progress"
          value={step + 1}
          max={steps.length}
        />
      </div>
      <form
        className="wizard-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (invalidKey) {
            document.getElementById(`guide-${invalidKey}`)?.focus();
            return;
          }
          if (step === steps.length - 1) {
            if (!fullError) onApply(plan, path);
          } else go(step + 1);
        }}
      >
        <header className="wizard-heading">
          <h2 ref={heading} tabIndex={-1} id="finance-guide-title">
            {current.title}
          </h2>
          <p>{current.intro}</p>
        </header>
        {step === 0 ? (
          <>
            <div className="wizard-roadmap">
              <div>
                <span>1</span>
                <strong>Feel steadier today</strong>
                <p>Understand your spending and cash cushion.</p>
              </div>
              <div>
                <span>2</span>
                <strong>Imagine your future</strong>
                <p>Explore when work could become optional.</p>
              </div>
              <div>
                <span>3</span>
                <strong>Leave with a first draft</strong>
                <p>Review your numbers, then try different possibilities.</p>
              </div>
            </div>
            <div className="wizard-tip">
              <Info size={19} />
              <div>
                <strong>Estimates welcome. No accounts to connect.</strong>
                <p>
                  Have a pay stub and account balances handy if you want. You
                  can use rough numbers now and refine them later. Nothing
                  changes in your current plan until you choose “Apply my plan.”
                </p>
              </div>
            </div>
            <div className="wizard-start-options">
              <button type="button" className="primary" onClick={startFresh}>
                Start with my own numbers <ArrowRight size={16} />
              </button>
              <button type="button" className="secondary" onClick={() => go(1)}>
                Walk through my current numbers
              </button>
            </div>
            <p className="finance-footnote">
              The planner initially contains sample numbers. Both your guide and
              planner are session-only: leaving or refreshing clears your work.
            </p>
          </>
        ) : (
          <>
            {step === 1 && (
              <p className="wizard-context">
                {usingCurrent
                  ? "We brought in your current planner values. Check each one—unchanged sample values are not your household’s data."
                  : "We’ve cleared the personal amounts so you can build your own plan. Estimates are fine; use 0 when you have none."}
              </p>
            )}
            {step === 4 && (
              <div
                className="wizard-paths"
                role="group"
                aria-label="Choose your retirement approach"
              >
                {PATHS.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={path === item.id}
                    onClick={() => setPath(item.id)}
                  >
                    <span>
                      {item.name}
                      {path === item.id && <Check size={17} />}
                    </span>
                    <small>{item.description}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="wizard-fields">
              {current.fields.map((key) => {
                const field = FIELDS.find((item) => item.key === key)!;
                const copy = explanations[key];
                const error = attempted ? fieldError(key) : null;
                return (
                  <section className="wizard-field" key={key}>
                    <label htmlFor={`guide-${key}`}>{copy.question}</label>
                    <p id={`guide-${key}-help`}>{copy.help}</p>
                    <GuideInput
                      id={`guide-${key}`}
                      value={draft[key]}
                      moneyField={field.unit.startsWith("$")}
                      unit={field.unit}
                      invalid={!!error}
                      description={`guide-${key}-help${error ? ` guide-${key}-error` : ""}`}
                      onChange={(value) =>
                        setDraft((previous) => ({ ...previous, [key]: value }))
                      }
                    />
                    {error && (
                      <p
                        id={`guide-${key}-error`}
                        className="finance-error"
                        role="alert"
                      >
                        {error}
                      </p>
                    )}
                    <details>
                      <summary>Help me estimate this</summary>
                      <p>{copy.example}</p>
                      {key === "retirementSpending" && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            const annual = plan.spending * 12;
                            setDraft((previous) => ({
                              ...previous,
                              retirementSpending: String(annual),
                              leanSpending: String(annual),
                              fatSpending: String(annual),
                            }));
                            setEstimateMessage(
                              "Used monthly spending × 12 for all three budgets. Adjust the simpler and flexible budgets below if you want different lifestyles.",
                            );
                          }}
                        >
                          Use my monthly spending × 12
                        </button>
                      )}
                    </details>
                  </section>
                );
              })}
            </div>
            {estimateMessage && (
              <p className="wizard-context" role="status">
                {estimateMessage}
              </p>
            )}
            {step === 2 &&
              Number.isFinite(plan.cash) &&
              Number.isFinite(plan.reserveMonths) && (
                <div className="wizard-tip">
                  <Info size={19} />
                  <div>
                    <strong>Your cushion, translated</strong>
                    <p>
                      {money(plan.cash)} covers about{" "}
                      {(plan.cash / plan.spending).toFixed(1)} months at your
                      current spending. Your {plan.reserveMonths}-month goal is{" "}
                      {money(plan.spending * plan.reserveMonths)}.
                    </p>
                    <p>
                      Choose a goal that fits your situation.{" "}
                      <a
                        href="https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund/"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Learn about emergency funds at the CFPB.
                      </a>
                    </p>
                  </div>
                </div>
              )}
            {step === 3 && Number.isFinite(plan.contribution) && (
              <div className="wizard-tip">
                <Info size={19} />
                <div>
                  <strong>
                    {plan.income - plan.spending - plan.contribution < 0
                      ? "These contributions aren’t fully funded yet."
                      : "Here’s what would be left each month."}
                  </strong>
                  <p>
                    {money(plan.income)} income − {money(plan.spending)}{" "}
                    spending − {money(plan.contribution)} investing ={" "}
                    {money(plan.income - plan.spending - plan.contribution)}.{" "}
                    {plan.income - plan.spending - plan.contribution < 0
                      ? "Try a smaller contribution or review spending. You can still explore this scenario, but it needs a cash-flow change to work."
                      : "The model uses this remaining money to estimate how quickly you could build your cash cushion."}
                  </p>
                </div>
              </div>
            )}
            {step === 4 && (
              <p className="wizard-context">
                Not sure which path fits? Start with FIRE as a comparison point.
                The three spending budgets can be the same for now; enter 0 for
                part-time pay if you don’t expect any. You can explore every
                path later.
              </p>
            )}
            {step === 5 && (
              <div className="wizard-tip">
                <Info size={19} />
                <div>
                  <strong>What this first estimate leaves out</strong>
                  <p>
                    It assumes steady growth and does not model market swings,
                    taxes, investment fees, pensions, Social Security, account
                    access rules, or spending down investments after retirement.
                    Include taxes and healthcare in your retirement budget. A
                    target is a conversation starter, not proof that it is safe
                    to retire.
                  </p>
                </div>
              </div>
            )}
            {step === 6 &&
              (result ? (
                <GuideReview plan={plan} path={path} edit={go} />
              ) : (
                <div className="wizard-tip">
                  <div>
                    <strong>Let’s check a few numbers first.</strong>
                    <p role="alert">{fullError}</p>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => go(1)}
                    >
                      Review my answers
                    </button>
                  </div>
                </div>
              ))}
          </>
        )}
        {step > 0 && (
          <footer className="wizard-footer">
            <button
              type="button"
              className="secondary"
              onClick={() => go(step - 1)}
            >
              <ArrowLeft size={16} /> Back
            </button>
            <span>
              {step === 6
                ? "Applies to this session only"
                : "Changes aren’t applied yet"}
            </span>
            <button
              className="primary"
              type="submit"
              disabled={step === 6 && !!fullError}
            >
              {step === 6 ? "Apply my plan" : "Continue"}
              <ArrowRight size={16} />
            </button>
          </footer>
        )}
      </form>
    </dialog>
  );
}

function GuideInput({
  id,
  value,
  moneyField,
  unit,
  invalid,
  description,
  onChange,
}: {
  id: string;
  value: string;
  moneyField: boolean;
  unit: string;
  invalid: boolean;
  description: string;
  onChange: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  const display =
    moneyField && !focused && value && Number.isFinite(Number(value))
      ? Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })
      : value;
  return (
    <div className="finance-number">
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={display}
        placeholder="Enter an estimate"
        aria-invalid={invalid}
        aria-describedby={description}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const next = event.target.value.replaceAll(",", "");
          if (/^-?\d*(?:\.\d{0,2})?$/.test(next)) onChange(next);
        }}
      />
      <span>{unit}</span>
    </div>
  );
}

function GuideReview({
  plan,
  path,
  edit,
}: {
  plan: Plan;
  path: PathId;
  edit: (step: number) => void;
}) {
  const r = calculatePlan(plan);
  const reached = r.reached[path];
  const name = PATHS.find((item) => item.id === path)!.name;
  const nextStep =
    r.freeCash < 0
      ? `Close the ${money(-r.freeCash)} monthly gap before treating the planned contributions as affordable.`
      : r.reserveGap > 0
        ? `Your cash goal is ${money(r.reserveTarget)}. There is ${money(r.reserveGap)} still to build.${r.reserveETA ? ` Putting all ${money(r.freeCash)} of your remaining monthly cash toward it would take about ${r.reserveETA} months.` : " There is no remaining monthly cash to fund it yet."}`
        : "Your cash meets the goal you chose. Next, compare a lower investment return to see how sensitive your retirement estimate is.";
  return (
    <div className="wizard-review">
      <section className="wizard-next">
        <p className="eyebrow">YOUR FIRST FOCUS</p>
        <h3>
          {r.freeCash < 0
            ? "Give your monthly plan room to work."
            : r.reserveGap > 0
              ? "Build the cushion you chose."
              : "Explore a less optimistic future."}
        </h3>
        <p>{nextStep}</p>
      </section>
      <section>
        <div>
          <h3>Everyday money</h3>
          <button type="button" onClick={() => edit(1)}>
            Edit cash flow
          </button>
        </div>
        <strong>{money(r.freeCash)} left per month</strong>
        <p>
          After {money(plan.spending)} of spending and{" "}
          {money(plan.contribution)} of investing, from {money(plan.income)}{" "}
          take-home income.
        </p>
        <button type="button" onClick={() => edit(3)}>
          Edit investing & ages
        </button>
      </section>
      <section>
        <div>
          <h3>Your cash cushion</h3>
          <button type="button" onClick={() => edit(2)}>
            Edit cushion
          </button>
        </div>
        <strong>{r.coverage.toFixed(1)} months covered</strong>
        <p>
          {money(plan.cash)} available, against your {plan.reserveMonths}-month
          goal. Cash is separate from retirement investments.
        </p>
      </section>
      <section>
        <div>
          <h3>Your {name} exploration</h3>
          <button type="button" onClick={() => edit(4)}>
            Edit retirement goal
          </button>
        </div>
        <strong>
          {money(r.targets[path])}{" "}
          {path === "coast" ? "needed today to coast" : "portfolio target"}
        </strong>
        <p>
          {reached === null
            ? `This milestone is not reached by age ${plan.retirementAge} under these assumptions.`
            : reached <= plan.age
              ? "Your current investments already meet this modeled threshold."
              : `The model first reaches this milestone at about age ${Math.ceil(reached * 10) / 10}.`}{" "}
          {path === "coast"
            ? "Coasting still requires work to cover all living costs until full retirement."
            : path === "barista"
              ? "This assumes part-time income continues indefinitely."
              : "This is a target estimate, not a guarantee that the money will last."}
        </p>
        {r.freeCash < 0 && (
          <p className="finance-error">
            This projection assumes contributions you cannot currently fund from
            the income entered.
          </p>
        )}
        <p>
          Assumptions: {plan.returnRate}% growth, {plan.inflation}% inflation,{" "}
          {plan.withdrawalRate}% withdrawal rate.
        </p>
        <button type="button" onClick={() => edit(5)}>
          Edit assumptions
        </button>
      </section>
      <div className="wizard-tip">
        <Check size={19} />
        <div>
          <strong>You’re ready to explore.</strong>
          <p>
            Apply this draft to see the chart. Blue fields are editable;
            calculated results update automatically. Save a named scenario
            before trying a “What if?” button to compare the difference.
            Refreshing or leaving clears this session.
          </p>
        </div>
      </div>
    </div>
  );
}
