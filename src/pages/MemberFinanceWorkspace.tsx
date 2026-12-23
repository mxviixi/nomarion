import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Membership } from "../lib/types";
import { aggregateProfiles, type FinancialProfile } from "../lib/memberFinance";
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
import { FinancePage, ProjectionChart } from "./FinancePage";

const emptyPlan: Plan = {
  ...SAMPLE_PLAN,
  income: 0,
  spending: 0,
  cash: 0,
  investments: 0,
  contribution: 0,
  retirementSpending: 0,
  leanSpending: 0,
  fatSpending: 0,
  partTimeIncome: 0,
};

export function MemberFinanceWorkspace({
  householdId,
  householdName,
  members,
  currentUserId,
  preview = false,
  previewLifetime = "refresh",
}: {
  householdId: string;
  householdName: string;
  members: Membership[];
  currentUserId: string;
  preview?: boolean;
  previewLifetime?: string;
}) {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<FinancialProfile[]>([]);
  const [selected, setSelected] = useState("household");
  const [loading, setLoading] = useState(!preview);
  const [ready, setReady] = useState(preview);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const requestVersion = useRef(0);
  const saveInFlight = useRef(false);
  const [path, setPath] = useState<PathId>("fire");
  useEffect(() => {
    if (preview) return;
    let active = true;
    async function fetchProfiles() {
      if (saveInFlight.current) return;
      const request = ++requestVersion.current;
      try {
        if (!supabase) throw new Error("unavailable");
        const response = await supabase
          .from("financial_profiles")
          .select("user_id,plan,updated_at,version")
          .eq("household_id", householdId);
        if (response.error) throw response.error;
        const next = response.data as FinancialProfile[];
        if (next.some(({ plan }) => !plan || validatePlan(plan)))
          throw new Error("invalid profile");
        if (active && request === requestVersion.current) {
          setError("");
          setProfiles(next);
          setReady(true);
        }
      } catch {
        if (active && request === requestVersion.current)
          setError(
            "Financial profiles could not be loaded. Please try again; previously loaded totals may be out of date.",
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchProfiles();
    const refresh = () => {
      void fetchProfiles();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("nomarion-finance-updated", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("nomarion-finance-updated", refresh);
      window.clearInterval(timer);
    };
  }, [householdId, preview, reload]);

  async function saveProfile(
    userId: string,
    plan: Plan,
    expectedVersion: number,
  ) {
    if (validatePlan(plan) || saveInFlight.current) return;
    saveInFlight.current = true;
    requestVersion.current += 1;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      let next: FinancialProfile = {
        user_id: userId,
        plan,
        updated_at: new Date().toISOString(),
      };
      if (!preview) {
        if (!supabase || userId !== user?.id) throw new Error("unauthorized");
        const response = await supabase
          .rpc("save_financial_profile_checked", {
            p_household_id: householdId,
            p_plan: plan,
            p_expected_version: expectedVersion,
          })
          .single();
        if (response.error) throw response.error;
        next = response.data as FinancialProfile;
        if (
          !next ||
          next.user_id !== userId ||
          !next.plan ||
          validatePlan(next.plan)
        )
          throw new Error("Invalid save response");
      }
      setProfiles((previous) => [
        ...previous.filter((p) => p.user_id !== userId),
        next,
      ]);
      setStatus(
        preview
          ? "Profile applied to the sample household for this session."
          : "Profile saved. Household totals are updated.",
      );
      return next.version ?? expectedVersion + 1;
    } catch {
      setError(
        "Your profile could not be saved or changed elsewhere. Your draft is still here; refresh saved profiles and review before trying again.",
      );
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }
  const included = profiles.filter((profile) =>
    members.some((member) => member.user_id === profile.user_id),
  );
  const totals = aggregateProfiles(included);
  const selectedProfile = included.find(
    (profile) => profile.user_id === selected,
  );
  const selectedMember = members.find((member) => member.user_id === selected);
  const memberName = (member: Membership) =>
    member.profile?.display_name || "Household member";
  return (
    <>
      <section
        className="finance member-finance-nav"
        aria-label="Financial views"
      >
        <div
          className="finance-profile-picker"
          role="group"
          aria-label="Financial profile"
        >
          <button
            aria-pressed={selected === "household"}
            onClick={() => setSelected("household")}
          >
            Household overview
          </button>
          {members.map((member) => (
            <button
              key={member.user_id}
              aria-pressed={selected === member.user_id}
              onClick={() => setSelected(member.user_id)}
            >
              {memberName(member)}
              {member.user_id === currentUserId ? " · You" : ""}
            </button>
          ))}
        </div>
        <p className="finance-footnote">
          {preview
            ? `Local preview · sample identities · profiles reset when you ${previewLifetime}. Both profiles are editable here.`
            : "Profiles are shared with your household; only you can edit yours."}{" "}
          Enter only your share of joint assets and expenses.
        </p>
        {status && <p role="status">{status}</p>}
        {error && (
          <p className="finance-error" role="alert">
            {error}{" "}
            <button
              className="secondary"
              onClick={() => setReload((value) => value + 1)}
            >
              Retry loading
            </button>
          </p>
        )}
        {loading && <p role="status">Loading financial profiles…</p>}
      </section>
      {!loading && ready && (
        <>
          {selected === "household" && (
            <main className="finance member-finance-overview">
              <div className="finance-section-heading">
                <div>
                  <h2>Your household at a glance</h2>
                  <p>
                    {included.length} of {members.length} members have a saved
                    profile.{" "}
                    {included.length < members.length
                      ? "Totals are incomplete until everyone adds their numbers."
                      : "All member profiles are included."}
                  </p>
                </div>
                {!preview && (
                  <button
                    className="secondary"
                    onClick={() => setReload((value) => value + 1)}
                  >
                    Refresh saved profiles
                  </button>
                )}
              </div>
              {included.length === 0 ? (
                <section className="finance-card empty">
                  <h2>Start with your own numbers.</h2>
                  <p>
                    No financial profiles yet. Sample assumptions are never
                    included in your household totals.
                  </p>
                  <button
                    className="primary"
                    disabled={!currentUserId}
                    onClick={() => setSelected(currentUserId)}
                  >
                    Set up my profile
                  </button>
                </section>
              ) : (
                <>
                  <section
                    className="finance-metrics"
                    aria-label="Household financial snapshot"
                  >
                    <Summary
                      label="Cash runway"
                      value={`${totals.coverage.toFixed(1)} months`}
                      detail={`${money(totals.cash)} in available reserves`}
                    />
                    <Summary
                      label="Monthly breathing room"
                      value={money(totals.freeCash)}
                      detail="after all spending and investing"
                    />
                    <Summary
                      label="Full FIRE target"
                      value={money(totals.targets.fire)}
                      detail="sum of individual retirement targets"
                    />
                  </section>
                  <section className="finance-card finance-reserve">
                    <div>
                      <p className="eyebrow">FIRST, A STRONG FOUNDATION</p>
                      <h2>
                        {totals.reserveGap === 0
                          ? "Your cash cushion is covered."
                          : "Build your household cushion."}
                      </h2>
                      <p>
                        {money(totals.reserveGap)} to go toward{" "}
                        {money(totals.reserveTarget)}.{" "}
                        {totals.reserveETA === null
                          ? "Positive monthly breathing room is needed to build reserves."
                          : `About ${totals.reserveETA} months at the combined monthly surplus.`}
                      </p>
                      <p className="finance-footnote">
                        Assumes members pool spare cash. Individual shortfalls
                        still need attention.
                      </p>
                    </div>
                    <progress
                      aria-label="Household reserve progress"
                      max={totals.reserveTarget}
                      value={Math.min(totals.cash, totals.reserveTarget)}
                    />
                  </section>
                  <section className="finance-card">
                    <p className="eyebrow">THE LONG VIEW</p>
                    <h2>Your shared path to financial freedom</h2>
                    <div
                      className="finance-path-tabs"
                      role="group"
                      aria-label="Household retirement approach"
                    >
                      {PATHS.map((item) => (
                        <button
                          key={item.id}
                          aria-pressed={path === item.id}
                          onClick={() => setPath(item.id)}
                        >
                          {item.name}
                        </button>
                      ))}
                    </div>
                    <h3>
                      {money(totals.targets[path])} combined{" "}
                      {PATHS.find((item) => item.id === path)!.name} target
                      {path === "coast" ? " today" : ""}
                    </h3>
                    <p>
                      Targets are calculated for each member, then added. Each
                      timeline keeps that member’s age, retirement date, and
                      return assumptions.
                    </p>
                    {included.map((profile) => {
                      const member = members.find(
                        (member) => member.user_id === profile.user_id,
                      )!;
                      return (
                        <div key={profile.user_id}>
                          <h3>{memberName(member)}</h3>
                          <div className="finance-chart-scroll" tabIndex={0}>
                            <ProjectionChart plan={profile.plan} path={path} />
                          </div>
                        </div>
                      );
                    })}
                  </section>
                </>
              )}
              <section className="finance-card">
                <h2>Member contributions</h2>
                <div
                  className="member-finance-table"
                  tabIndex={0}
                  role="region"
                  aria-label="Member contributions table"
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col">Income / mo</th>
                        <th scope="col">Spending / mo</th>
                        <th scope="col">Investing / mo</th>
                        <th scope="col">Invested assets</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((member) => {
                        const profile = included.find(
                          (p) => p.user_id === member.user_id,
                        );
                        return (
                          <tr key={member.user_id}>
                            <th scope="row">
                              <button
                                className="secondary"
                                onClick={() => setSelected(member.user_id)}
                              >
                                {memberName(member)}
                              </button>
                            </th>
                            {(
                              [
                                "income",
                                "spending",
                                "contribution",
                                "investments",
                              ] as const
                            ).map((key) => (
                              <td key={key}>
                                {profile ? money(profile.plan[key]) : "—"}
                              </td>
                            ))}
                            <td>
                              {profile
                                ? calculatePlan(profile.plan).freeCash < 0
                                  ? "Monthly shortfall"
                                  : "Profile saved"
                                : "Not started"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {included.length > 0 && (
                      <tfoot>
                        <tr>
                          <th scope="row">Household total</th>
                          <td>{money(totals.income)}</td>
                          <td>{money(totals.spending)}</td>
                          <td>{money(totals.contribution)}</td>
                          <td>{money(totals.investments)}</td>
                          <td>{included.length} included</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </section>
            </main>
          )}
          {members
            .filter((member) => preview || member.user_id === currentUserId)
            .map((member) => (
              <div key={member.user_id} hidden={selected !== member.user_id}>
                <FinancePage
                  householdName={`${memberName(member)} · Individual profile`}
                  preview={preview}
                  initialVersion={
                    included.find((p) => p.user_id === member.user_id)
                      ?.version ?? 0
                  }
                  initialPlan={
                    included.find((p) => p.user_id === member.user_id)?.plan ??
                    emptyPlan
                  }
                  onSaveProfile={(plan, version) =>
                    saveProfile(member.user_id, plan, version)
                  }
                  saving={saving}
                />
              </div>
            ))}
          {selected !== "household" &&
            !preview &&
            selected !== currentUserId &&
            selectedMember && (
              <main className="finance">
                <section className="finance-card">
                  <h2>{memberName(selectedMember)}’s financial profile</h2>
                  <p>Only this member can update their numbers.</p>
                  {!selectedProfile ? (
                    <p>This member hasn’t saved a profile yet.</p>
                  ) : (
                    <>
                      <dl className="member-finance-values">
                        {FIELDS.map((field) => (
                          <div key={field.key}>
                            <dt>{field.label}</dt>
                            <dd>
                              {field.unit.startsWith("$")
                                ? money(selectedProfile.plan[field.key])
                                : selectedProfile.plan[field.key]}{" "}
                              {field.unit.startsWith("$") ? "" : field.unit}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="finance-chart-scroll" tabIndex={0}>
                        <ProjectionChart
                          plan={selectedProfile.plan}
                          path="fire"
                        />
                      </div>
                    </>
                  )}
                </section>
              </main>
            )}
        </>
      )}
    </>
  );
}
function Summary({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="finance-card finance-metric">
      <div>{label}</div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}
