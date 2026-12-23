import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Calculator,
  Compass,
  Check,
  ChevronDown,
  FlaskConical,
  Landmark,
  Plus,
  PencilLine,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import "./finance-onboarding.css";
import { useOptionalLocalDemo } from "../lib/localDemo";
import { FinanceGuide } from "../components/FinanceGuide";
import { useHouseholds } from "../lib/households";
import { MemberFinanceWorkspace } from "./MemberFinanceWorkspace";
import {
  calculatePlan,
  compactMoney,
  FIELDS,
  money,
  PATHS,
  SAMPLE_PLAN,
  validatePlan,
  type PathId,
  type Plan,
} from "../lib/finance";

export function HouseholdFinancePage() {
  const { current, members, membership } = useHouseholds();
  return current ? (
    <MemberFinanceWorkspace
      key={current.id}
      householdId={current.id}
      householdName={current.name}
      members={members}
      currentUserId={membership?.user_id ?? ""}
    />
  ) : (
    <main className="empty">
      <h2>Choose a household first</h2>
      <p>Join a household to open its planning workspace.</p>
    </main>
  );
}
export function FinancePreview() {
  const demo = useOptionalLocalDemo();
  return (
    <MemberFinanceWorkspace
      householdName={demo?.householdName ?? "Sample household"}
      householdId="preview"
      currentUserId={demo ? "alex" : "matthew"}
      members={[
        {
          household_id: "preview",
          user_id: demo ? "alex" : "matthew",
          is_admin: true,
          joined_at: "",
          profile: {
            id: demo ? "alex" : "matthew",
            display_name: demo ? "Alex" : "Matthew (sample)",
          },
        },
        {
          household_id: "preview",
          user_id: demo ? "sam" : "ariel",
          is_admin: false,
          joined_at: "",
          profile: {
            id: demo ? "sam" : "ariel",
            display_name: demo ? "Sam" : "Ariel (sample)",
          },
        },
      ]}
      preview
      previewLifetime={demo ? "leave or reload" : "refresh"}
    />
  );
}
type SavedScenario = { id: number; name: string; plan: Plan };
export function FinancePage({
  householdName,
  preview = false,
  initialPlan = SAMPLE_PLAN,
  initialVersion = 0,
  onSaveProfile,
  saving = false,
}: {
  householdName: string;
  preview?: boolean;
  initialPlan?: Plan;
  initialVersion?: number;
  onSaveProfile?: (plan: Plan, version: number) => Promise<number | undefined>;
  saving?: boolean;
}) {
  const draftVersion = useRef(initialVersion);
  const [draft, setDraft] = useState<Record<keyof Plan, string>>(
    () =>
      Object.fromEntries(
        Object.entries(initialPlan).map(([k, v]) => [k, String(v)]),
      ) as Record<keyof Plan, string>,
  );
  const [path, setPath] = useState<PathId>("fire");
  const [saved, setSaved] = useState<SavedScenario[]>([]);
  const [name, setName] = useState("My alternative");
  const [message, setMessage] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideApplied, setGuideApplied] = useState(false);
  const [reloadReview, setReloadReview] = useState(false);
  const [retirementOpen, setRetirementOpen] = useState(
    !onSaveProfile || initialVersion > 0,
  );
  const [cashAttempted, setCashAttempted] = useState(false);
  const guideTrigger = useRef<HTMLButtonElement>(null);
  function closeGuide() {
    setGuideOpen(false);
    requestAnimationFrame(() => guideTrigger.current?.focus());
  }
  const plan = Object.fromEntries(
    Object.entries(draft).map(([k, v]) => [
      k,
      v.trim() === "" ? NaN : Number(v),
    ]),
  ) as Plan;
  const error = validatePlan(plan);
  const result = error ? null : calculatePlan(plan);
  const chosen = PATHS.find((p) => p.id === path)!;
  const cashFields = FIELDS.slice(2, 6);
  const cashError = cashFields.find(
    (field) =>
      !draft[field.key].trim() ||
      !Number.isFinite(plan[field.key]) ||
      plan[field.key] < field.min ||
      plan[field.key] > field.max,
  );
  const cashTarget =
    Number.isFinite(plan.spending) && Number.isFinite(plan.reserveMonths)
      ? plan.spending * plan.reserveMonths
      : null;
  const monthlyRoom =
    Number.isFinite(plan.income) && Number.isFinite(plan.spending)
      ? plan.income - plan.spending
      : null;
  function load(next: Plan) {
    setDraft(
      Object.fromEntries(
        Object.entries(next).map(([k, v]) => [k, String(v)]),
      ) as Record<keyof Plan, string>,
    );
  }
  function save() {
    if (!result || !name.trim() || saved.length >= 3) return;
    setSaved([
      ...saved,
      { id: Date.now(), name: name.trim(), plan: { ...plan } },
    ]);
    setMessage(`“${name.trim()}” added to comparison.`);
  }
  const ageLabel = (age: number | null) =>
    age === null
      ? `Not by ${plan.retirementAge}`
      : age <= plan.age
        ? "Already reached"
        : `Age ${Math.ceil(age * 10) / 10}`;
  return (
    <main className="finance">
      {!onSaveProfile && (
        <div className="finance-topline">
          <Link className="back" to={preview ? "/local/finance" : "/"}>
            {preview ? "Nomarion / Finance" : "← All apps / Finance"}
          </Link>
          <span className="finance-pill">
            <FlaskConical size={13} /> Interactive MVP
          </span>
        </div>
      )}
      <header className="finance-header">
        <div>{onSaveProfile ? <h2>Your plan</h2> : <h1>Finance</h1>}</div>
        <div className="finance-header-note">
          <small>USD · today’s purchasing power</small>
        </div>
      </header>
      {onSaveProfile && retirementOpen && (
        <section className="finance-demo" aria-label="Save personal profile">
          <span>
            {preview
              ? "Applying updates the fictional sample household for this visit."
              : "Saving shares your numbers with the household and updates its totals."}
          </span>
          <button
            className="primary"
            disabled={!!error || saving}
            onClick={async () => {
              const next = await onSaveProfile(plan, draftVersion.current);
              if (next !== undefined) draftVersion.current = next;
            }}
          >
            {saving
              ? preview
                ? "Applying…"
                : "Saving…"
              : preview
                ? "Apply sample profile"
                : "Save my financial profile"}
          </button>
        </section>
      )}
      {onSaveProfile && initialVersion !== draftVersion.current && (
        <section className="finance-demo" aria-label="Saved profile changed">
          <p>
            Your saved profile changed. This draft still uses the earlier
            values.
          </p>
          {reloadReview ? (
            <>
              <p>Replace this draft with the latest saved values?</p>
              <button
                className="secondary"
                onClick={() => {
                  setDraft(
                    Object.fromEntries(
                      Object.entries(initialPlan).map(([k, v]) => [
                        k,
                        String(v),
                      ]),
                    ) as Record<keyof Plan, string>,
                  );
                  draftVersion.current = initialVersion;
                  setReloadReview(false);
                }}
              >
                Replace draft
              </button>
              <button
                className="secondary"
                onClick={() => setReloadReview(false)}
              >
                Keep draft
              </button>
            </>
          ) : (
            <button className="secondary" onClick={() => setReloadReview(true)}>
              Review latest saved profile
            </button>
          )}
        </section>
      )}
      {onSaveProfile && !retirementOpen && (
        <section
          className="finance-first-step"
          aria-labelledby="cash-start-title"
        >
          <p className="eyebrow">START WITH THE BASICS</p>
          <h2 id="cash-start-title">Build your cash picture</h2>
          <p>
            Add four estimates for a useful starting point. You can explore
            retirement assumptions next.
          </p>
          <InputGroup
            title="Income, spending and reserves"
            fields={cashFields.map((field) =>
              field.key === "spending"
                ? { ...field, label: "Your monthly spending" }
                : field,
            )}
            draft={draft}
            setDraft={setDraft}
            showValidation={cashAttempted}
          />
          {cashAttempted && cashError && (
            <p className="finance-error" role="alert">
              Enter an estimate for each cash field. Zero is okay where the
              field allows it.
            </p>
          )}
          <div className="finance-cash-preview" aria-label="Cash summary">
            <article className="finance-card finance-metric">
              <div>Monthly breathing room</div>
              <strong>
                {monthlyRoom === null
                  ? "Add income and spending"
                  : money(monthlyRoom)}
              </strong>
              <small>before retirement contributions</small>
            </article>
            <article className="finance-card finance-metric">
              <div>Cash reserve goal</div>
              <strong>
                {cashTarget === null
                  ? "Add spending and a goal"
                  : money(cashTarget)}
              </strong>
              <small>
                {cashTarget !== null && Number.isFinite(plan.cash)
                  ? `${money(Math.max(0, cashTarget - plan.cash))} still to build`
                  : "based on your monthly spending"}
              </small>
            </article>
          </div>
          <button
            className="primary"
            onClick={(event) => {
              setCashAttempted(true);
              if (!cashError) setRetirementOpen(true);
              else {
                const index = cashFields.findIndex(
                  (field) => field.key === cashError.key,
                );
                event.currentTarget
                  .closest("section")
                  ?.querySelectorAll<HTMLInputElement>("input")
                  [index]?.focus();
              }
            }}
          >
            Continue to retirement planning
          </button>
        </section>
      )}
      {retirementOpen && (
        <section className="finance-guide-launch" aria-label="Guided planning">
          <div>
            <h2>Guided planning</h2>
          </div>
          <button
            ref={guideTrigger}
            className="primary"
            onClick={() => setGuideOpen(true)}
          >
            <Compass size={18} /> Guide me step by step
          </button>
        </section>
      )}
      {guideApplied && (
        <p className="wizard-applied" role="status">
          <Check size={17} /> Guided plan applied. Add a temporary comparison to
          keep this version during this session.
        </p>
      )}
      {guideOpen && (
        <FinanceGuide
          initialPlan={plan}
          initialPath={path}
          onClose={closeGuide}
          onApply={(next, nextPath) => {
            load(next);
            setPath(nextPath);
            closeGuide();
            setGuideApplied(true);
            setMessage("Guided plan applied to your workspace.");
          }}
        />
      )}
      <div className="finance-demo finance-draft-note">
        <small>
          {onSaveProfile
            ? "Edits are drafts until you save your profile · temporary comparisons are never saved · no bank connections"
            : "Session only · resets when you leave or refresh · no bank connections"}
        </small>
      </div>
      {retirementOpen && (
        <details className="inline-help">
          <summary>How to use this planner</summary>
          <section className="finance-guide" aria-label="Planner instructions">
            <div className="finance-guide-intro">
              <strong>Edit assumptions to update your outlook.</strong>
            </div>
            <ol>
              <li>
                <span>1</span>
                <div>
                  <strong>Edit blue fields</strong>
                  <small>
                    {onSaveProfile
                      ? "Enter your individual assumptions"
                      : "Enter your household assumptions"}
                  </small>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Choose a FIRE path</strong>
                  <small>Switch the retirement approach</small>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Review calculated results</strong>
                  <small>Cards and charts update for you</small>
                </div>
              </li>
              <li>
                <span>4</span>
                <div>
                  <strong>Add a temporary comparison</strong>
                  <small>Compare up to three session-only possibilities</small>
                </div>
              </li>
            </ol>
          </section>
        </details>
      )}
      {retirementOpen && (
        <div className="finance-layout">
          <aside className="finance-inputs">
            <div className="finance-section-heading">
              <h2>Your starting point</h2>
              <button
                className="finance-icon-button"
                aria-label="Reset to sample numbers"
                onClick={() => {
                  load(SAMPLE_PLAN);
                  setMessage("Sample numbers restored.");
                }}
              >
                <RotateCcw size={16} />
              </button>
            </div>
            <p className="finance-muted">
              Change a number. See the bigger picture.
            </p>
            <div
              className="finance-control-key"
              aria-label="Planner visual key"
            >
              <span className="adjustable">
                <PencilLine size={13} /> Adjustable
              </span>
              <span>
                <Calculator size={13} /> Calculated
              </span>
            </div>
            <InputGroup
              title={
                onSaveProfile
                  ? "01 / Your cash flow"
                  : "01 / Household cash flow"
              }
              fields={FIELDS.slice(2, 6).map((field) =>
                onSaveProfile && field.key === "spending"
                  ? { ...field, label: "Your monthly spending" }
                  : field,
              )}
              draft={draft}
              setDraft={setDraft}
            />
            <InputGroup
              title="02 / Retirement foundation"
              fields={[...FIELDS.slice(0, 2), ...FIELDS.slice(6, 9)]}
              draft={draft}
              setDraft={setDraft}
            />
            <details className="finance-details">
              <summary>
                Return & retirement assumptions <ChevronDown size={15} />
              </summary>
              <InputGroup
                title="Adjust your model"
                fields={FIELDS.slice(9)}
                draft={draft}
                setDraft={setDraft}
              />
            </details>
            {error && (
              <p className="finance-error" role="alert">
                {error}
              </p>
            )}
          </aside>
          <div className="finance-results">
            {!result ? (
              <section className="finance-card empty">
                <h2>Let’s check those numbers.</h2>
                <p>
                  Update the highlighted assumptions to see your projection.
                </p>
              </section>
            ) : (
              <>
                <section
                  aria-label="Financial snapshot"
                  className="finance-metrics"
                >
                  <Metric
                    icon={<ShieldCheck size={18} />}
                    label="Cash runway"
                    value={`${result.coverage.toFixed(1)} months`}
                    detail={`of your ${plan.reserveMonths}-month reserve goal`}
                  />
                  <Metric
                    icon={<TrendingUp size={18} />}
                    label="Monthly breathing room"
                    value={money(result.freeCash)}
                    detail="after spending & investing"
                    warning={result.freeCash < 0}
                  />
                  <Metric
                    icon={<Landmark size={18} />}
                    label="Full FIRE target"
                    value={compactMoney(result.targets.fire)}
                    detail={`${plan.withdrawalRate}% withdrawal · ${money(plan.retirementSpending)}/yr`}
                  />
                </section>
                <section className="finance-card finance-reserve">
                  <div>
                    <div className="finance-result-label">
                      <p className="eyebrow">FIRST, A STRONG FOUNDATION</p>
                      <span>
                        <Calculator size={12} /> Calculated result
                      </span>
                    </div>
                    <h2>
                      {result.reserveGap === 0
                        ? "Your cash cushion is covered."
                        : "Give everyday life a little more security."}
                    </h2>
                    <p>
                      {result.reserveGap === 0
                        ? "Your available cash meets the reserve goal you set."
                        : `${money(result.reserveGap)} to go. ${result.reserveETA === null ? "Create positive monthly breathing room to build this reserve." : `About ${result.reserveETA} months if all remaining cash goes to reserves.`}`}
                    </p>
                    {result.freeCash < 0 && (
                      <p className="finance-error">
                        Your plan spends {money(-result.freeCash)} more than you
                        take home each month. The retirement projection assumes
                        contributions are funded; adjust your cash flow to make
                        it feasible.
                      </p>
                    )}
                  </div>
                  <div className="reserve-progress">
                    <div>
                      <strong>{money(plan.cash)}</strong>
                      <span>of {money(result.reserveTarget)}</span>
                    </div>
                    <progress
                      aria-label="Cash reserve goal progress"
                      max={result.reserveTarget}
                      value={Math.min(plan.cash, result.reserveTarget)}
                    />
                    <small>
                      Cash stays separate from retirement investments.
                    </small>
                  </div>
                </section>
                <section className="finance-card finance-projection">
                  <div className="finance-section-heading">
                    <div>
                      <p className="eyebrow">THE LONG VIEW</p>
                      <h2>Your path to financial freedom</h2>
                    </div>
                    <span className="finance-pill">
                      {(result.realReturn * 100).toFixed(1)}% real return
                    </span>
                  </div>
                  <div
                    className="finance-path-tabs"
                    role="group"
                    aria-label="Retirement approach"
                  >
                    <span className="finance-choice-label">
                      <PencilLine size={12} /> Your choice
                    </span>
                    {PATHS.map((p) => (
                      <button
                        key={p.id}
                        aria-pressed={path === p.id}
                        onClick={() => setPath(p.id)}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                  <div className="finance-path-summary">
                    <div>
                      <span className="finance-muted">
                        {path === "coast"
                          ? "Portfolio needed today to coast"
                          : `${chosen.name} portfolio target`}
                      </span>
                      <strong>{money(result.targets[path])}</strong>
                      <p>{chosen.description}</p>
                    </div>
                    <div>
                      <span className="finance-muted">Estimated milestone</span>
                      <strong>{ageLabel(result.reached[path])}</strong>
                      <p>with your current contributions</p>
                    </div>
                  </div>
                  <div className="finance-chart-scroll" tabIndex={0}>
                    <ProjectionChart plan={plan} path={path} />
                  </div>
                  <p className="finance-chart-mobile-hint">
                    Swipe sideways to explore the full timeline.
                  </p>
                  <div className="finance-chart-footer">
                    <span>
                      <i /> Your projected investments
                    </span>
                    <span>
                      <i className="target" />{" "}
                      {path === "coast"
                        ? "Coast threshold at each age"
                        : `${chosen.name} target`}
                    </span>
                    <strong>
                      {compactMoney(result.projected)} at age{" "}
                      {plan.retirementAge}
                    </strong>
                  </div>
                  <p className="finance-footnote">
                    Projection continues contributions until age{" "}
                    {plan.retirementAge}; reaching a milestone does not switch
                    off contributions or start withdrawals.
                  </p>
                </section>
                <section className="finance-card">
                  <div className="finance-section-heading">
                    <div>
                      <p className="eyebrow">
                        SMALL CHANGES, DIFFERENT FUTURES
                      </p>
                      <h2>What if you…</h2>
                      <p className="finance-action-hint">
                        <PencilLine size={12} /> These buttons change your
                        inputs
                      </p>
                    </div>
                  </div>
                  <div className="finance-experiments">
                    <button
                      onClick={() => {
                        load({
                          ...plan,
                          contribution: Math.min(
                            1000000,
                            plan.contribution + 500,
                          ),
                        });
                        setMessage(
                          "Added $500 to monthly investing. Check the effect on cash flow.",
                        );
                      }}
                    >
                      <Plus size={18} />
                      <strong>Invest $500 more</strong>
                      <span>Trade breathing room for future growth</span>
                      <ArrowUpRight size={17} />
                    </button>
                    <button
                      onClick={() => {
                        load({
                          ...plan,
                          spending: Math.max(1, plan.spending - 500),
                        });
                        setMessage(
                          "Reduced monthly spending by $500; freed cash goes toward reserves.",
                        );
                      }}
                    >
                      <ShieldCheck size={18} />
                      <strong>Spend $500 less</strong>
                      <span>Build your cash cushion sooner</span>
                      <ArrowUpRight size={17} />
                    </button>
                    <button
                      onClick={() => {
                        load({
                          ...plan,
                          returnRate: Math.max(-10, plan.returnRate - 2),
                        });
                        setMessage(
                          "Reduced the assumed nominal return by 2 percentage points.",
                        );
                      }}
                    >
                      <TrendingUp size={18} />
                      <strong>Expect lower returns</strong>
                      <span>Stress-test with 2 points less growth</span>
                      <ArrowUpRight size={17} />
                    </button>
                  </div>
                </section>
              </>
            )}
            <section className="finance-card finance-notebook">
              <div className="finance-section-heading">
                <div>
                  <p className="eyebrow">EXPLORE SIDE BY SIDE</p>
                  <h2>Temporary comparisons</h2>
                  <p className="finance-action-hint">
                    <PencilLine size={12} /> Name a snapshot of your current
                    inputs
                  </p>
                </div>
                <span className="finance-muted">{saved.length} / 3 added</span>
              </div>
              <div className="finance-save">
                <label>
                  Scenario name
                  <input
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!!error || !name.trim() || saved.length >= 3}
                  onClick={save}
                >
                  <Plus size={16} /> Add temporary comparison
                </button>
              </div>
              <p className="finance-footnote">
                Comparisons stay in this session only and are never included
                when you save your profile. Each uses its own assumptions.
              </p>
              {saved.length === 0 ? (
                <p className="finance-notebook-empty">
                  Add your starting plan, then change a few numbers to compare
                  possible futures. These snapshots are never saved with your
                  profile.
                </p>
              ) : (
                <div className="finance-scenario-grid">
                  {saved.map((s) => {
                    const r = calculatePlan(s.plan);
                    return (
                      <article key={s.id}>
                        <div className="finance-section-heading">
                          <h3>{s.name}</h3>
                          <button
                            className="finance-icon-button"
                            aria-label={`Remove ${s.name}`}
                            onClick={() =>
                              setSaved(saved.filter((item) => item.id !== s.id))
                            }
                          >
                            <X size={16} />
                          </button>
                        </div>
                        <dl>
                          <div>
                            <dt>Full FIRE milestone</dt>
                            <dd>
                              {r.reached.fire === null
                                ? `Not by ${s.plan.retirementAge}`
                                : r.reached.fire <= s.plan.age
                                  ? "Already reached"
                                  : `Age ${Math.ceil(r.reached.fire * 10) / 10}`}
                            </dd>
                          </div>
                          <div>
                            <dt>Monthly investing</dt>
                            <dd>{money(s.plan.contribution)}</dd>
                          </div>
                          <div>
                            <dt>Breathing room</dt>
                            <dd>{money(r.freeCash)}</dd>
                          </div>
                          <div>
                            <dt>At age {s.plan.retirementAge}</dt>
                            <dd>{compactMoney(r.projected)}</dd>
                          </div>
                        </dl>
                        {r.freeCash < 0 && (
                          <p className="finance-error">
                            Unfunded monthly shortfall
                          </p>
                        )}
                        <button
                          className="secondary"
                          onClick={() => {
                            load(s.plan);
                            setMessage(`Loaded “${s.name}”.`);
                          }}
                        >
                          Load comparison
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
            <details className="finance-card finance-method">
              <summary>
                Understand the math & the limits <ChevronDown size={18} />
              </summary>
              <div>
                <h3>A model for conversation, not a forecast.</h3>
                <p>
                  FIRE means financial independence, retire early. Full, Lean,
                  and Fat targets equal their annual budgets divided by the
                  withdrawal rate. Barista subtracts annual part-time take-home
                  pay first (never below zero) and assumes that pay continues
                  indefinitely. It does not model a later transition to full
                  retirement.
                </p>
                <p>
                  Coast discounts the full FIRE target back from your retirement
                  age using the real return. Its threshold changes with time.
                  Coasting assumes you can pay all living costs from work
                  without withdrawing from investments.
                </p>
                <p>
                  Real return = (1 + nominal return) / (1 + inflation) − 1.
                  Investments compound monthly, with contributions at month-end.
                  Contributions and budgets remain constant in today’s dollars,
                  meaning nominal amounts must rise with inflation. Milestones
                  are checked monthly through your full retirement age; ages
                  round up to the next tenth.
                </p>
                <p>
                  Cash reserve target = monthly spending × reserve months.
                  Remaining cash is assumed to fund the reserve; cash earns no
                  interest here. Include debt payments and irregular expenses in
                  spending. Retirement budgets should include taxes and
                  healthcare. The model excludes pensions, Social Security,
                  tax-account rules, debt balances, investment fees, market
                  volatility, and post-retirement drawdown. A withdrawal rate is
                  an assumption, not a guarantee, especially over long early
                  retirements.
                </p>
                <p>
                  Learn more:{" "}
                  <a
                    href="https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CFPB: building an emergency fund
                  </a>{" "}
                  ·{" "}
                  <a
                    href="https://www.fidelity.com/learning-center/personal-finance/what-is-fat-fire"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Fidelity: FIRE approaches
                  </a>
                  . The sample inputs are illustrative, not recommendations or
                  personalized financial advice.
                </p>
              </div>
            </details>
          </div>
        </div>
      )}
      <p className="finance-status" role="status">
        {message && (
          <>
            <Check size={15} />
            {message}
          </>
        )}
      </p>
      <footer className="finance-bottom">
        NOMARION FINANCE <span>A little clarity. A lot of possibility.</span>
      </footer>
    </main>
  );
}
function InputGroup({
  title,
  fields,
  draft,
  setDraft,
  showValidation = true,
}: {
  title: string;
  fields: typeof FIELDS;
  draft: Record<keyof Plan, string>;
  setDraft: (value: Record<keyof Plan, string>) => void;
  showValidation?: boolean;
}) {
  const formatEntryValue = (value: string, isMoney: boolean) => {
    if (!isMoney || value === "" || value === "-" || value.endsWith("."))
      return value;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return value;
    const fractionDigits = value.includes(".")
      ? Math.min(value.split(".")[1]?.length ?? 0, 2)
      : 0;
    return parsed.toLocaleString("en-US", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
  };

  return (
    <fieldset className="finance-fields">
      <legend>{title}</legend>
      {fields.map((f) => {
        const isMoney = f.unit.startsWith("$");
        return (
          <label key={f.key}>
            <span className="finance-field-label">
              {f.label}
              <small>
                <PencilLine size={11} /> Adjust
              </small>
            </span>
            <div className="finance-number">
              <input
                aria-label={f.label}
                type={isMoney ? "text" : "number"}
                min={f.min}
                max={f.max}
                step="any"
                inputMode="decimal"
                value={formatEntryValue(draft[f.key], isMoney)}
                aria-invalid={
                  showValidation &&
                  (draft[f.key].trim() === "" ||
                    !Number.isFinite(Number(draft[f.key])) ||
                    Number(draft[f.key]) < f.min ||
                    Number(draft[f.key]) > f.max)
                }
                onChange={(e) => {
                  const value = isMoney
                    ? e.target.value.replaceAll(",", "")
                    : e.target.value;
                  if (!isMoney || /^-?\d*(?:\.\d{0,2})?$/.test(value))
                    setDraft({ ...draft, [f.key]: value });
                }}
              />
              <span>{f.unit}</span>
            </div>
          </label>
        );
      })}
    </fieldset>
  );
}
function Metric({
  icon,
  label,
  value,
  detail,
  warning,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  warning?: boolean;
}) {
  return (
    <article
      className={`finance-card finance-metric ${warning ? "warning" : ""}`}
    >
      <div>
        {icon}
        <span>{label}</span>
        <small className="finance-calculated-tag">
          <Calculator size={11} /> Calculated
        </small>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}
export function ProjectionChart({ plan, path }: { plan: Plan; path: PathId }) {
  const r = calculatePlan(plan);
  const targetAt = (age: number) =>
    path === "coast"
      ? r.targets.fire / Math.pow(1 + r.realReturn, plan.retirementAge - age)
      : r.targets[path];
  const max =
    Math.max(
      r.projected,
      plan.investments,
      ...r.points.map((p) => targetAt(p.age)),
      1,
    ) * 1.12;
  const x = (age: number) =>
    70 + ((age - plan.age) / (plan.retirementAge - plan.age)) * 620;
  const y = (amount: number) => 225 - (amount / max) * 190;
  const line = r.points.map((p) => `${x(p.age)},${y(p.balance)}`).join(" ");
  const targetLine = r.points
    .map((p) => `${x(p.age)},${y(targetAt(p.age))}`)
    .join(" ");
  return (
    <svg
      className="finance-chart"
      viewBox="0 0 720 260"
      role="img"
      aria-label={`Investments grow from ${money(plan.investments)} at age ${plan.age} to ${money(r.projected)} at age ${plan.retirementAge}. ${path === "coast" ? "Coast threshold rises to the full FIRE target at retirement." : `Target ${money(r.targets[path])}.`} Estimated milestone ${r.reached[path] === null ? "not reached by retirement age" : `age ${Math.ceil(r.reached[path]! * 10) / 10}`}.`}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line
            x1="70"
            x2="690"
            y1={y(max * f)}
            y2={y(max * f)}
            className="chart-grid"
          />
          <text x="58" y={y(max * f) + 4} textAnchor="end">
            {compactMoney(max * f)}
          </text>
        </g>
      ))}
      <polygon points={`70,225 ${line} 690,225`} className="chart-area" />
      <polyline points={targetLine} className="chart-target" />
      <polyline points={line} className="chart-line" />
      <circle cx="690" cy={y(r.projected)} r="4" className="chart-dot" />
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <text key={f} x={70 + f * 620} y="250" textAnchor="middle">
          {Math.round(plan.age + f * (plan.retirementAge - plan.age))}
        </text>
      ))}
    </svg>
  );
}
