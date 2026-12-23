import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PLANS, TOPUPS, type Entitlements } from "../../shared/ai/catalog";
import { aiRequest, post } from "../lib/ai/client";
export function AIBillingPage() {
  const [ent, setEnt] = useState<Entitlements | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    aiRequest<Entitlements>("/ai/entitlements")
      .then((v) => {
        if (alive) setEnt(v);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function buy(selection: string, portal = false) {
    setBusy(true);
    setError("");
    try {
      const result = await aiRequest<{ url: string }>(
        portal ? "/billing/portal" : "/billing/checkout",
        post({ selection, requestId: crypto.randomUUID() }),
      );
      const target = new URL(result.url);
      if (
        target.protocol !== "https:" ||
        !["checkout.stripe.com", "billing.stripe.com"].includes(target.hostname)
      )
        throw new Error("Invalid checkout destination.");
      window.location.assign(result.url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const format = (n: number) =>
    (n / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 });
  return (
    <main className="ai-page">
      <Link to="/ai">← Back to assistant</Link>
      <p className="eyebrow">LUNA</p>
      <h1>Plan & usage</h1>
      <p>One allowance across your households and apps.</p>
      {ent && (
        <div className="ai-balance-grid">
          <div>
            <strong>{format(ent.weekly)} credits</strong>
            <span>
              Weekly remaining · resets {new Date(ent.weekEnd).toLocaleString()}
            </span>
          </div>
          <div>
            <strong>{format(ent.monthly)} credits</strong>
            <span>
              Monthly remaining · resets{" "}
              {new Date(ent.monthEnd).toLocaleString()}
            </span>
          </div>
          <div>
            <strong>{format(ent.wallet)} credits</strong>
            <span>Purchased balance</span>
          </div>
        </div>
      )}
      <p>Available credits are the smaller weekly or monthly balance.</p>
      <details className="inline-help">
        <summary>How credits work</summary>
        <p>
          Usage depends on the model, conversation length, attachments, and
          follow-up calculations. Pending responses reserve credits until usage
          is known. 1,000 credits represents $1 of metered AI cost.
        </p>
      </details>
      {!ent?.billingEnabled && (
        <p className="notice">
          Pilot: paid plans and extra credits are unavailable. Prices below are
          proposed.
        </p>
      )}
      {ent?.billingEnabled && (
        <p className="notice">
          Billing is in test mode. These purchases do not charge real money.
        </p>
      )}
      {new URLSearchParams(window.location.search).has("payment") && (
        <p className="notice">
          Verifying payment. Credits appear after confirmation.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="ai-plan-grid">
        {Object.entries(PLANS).map(([id, p]) => (
          <section key={id} className="ai-plan">
            <p className="eyebrow">
              {p.name}
              {ent?.tier === id ? " · YOUR PLAN" : ""}
            </p>
            <h2>
              ${p.dollars}
              <small> / month</small>
            </h2>
            <p>
              {id === "base"
                ? "Luna models"
                : "Additional models at a future launch · currently locked"}
            </p>
            <ul>
              <li>{p.weekly.toLocaleString()} weekly credits</li>
              <li>{p.monthly.toLocaleString()} monthly credits</li>
              <li>Household context and attachments</li>
            </ul>
            {id !== "base" && (
              <button
                disabled={busy || !ent?.billingEnabled || ent?.tier === id}
                onClick={() => void buy(id)}
              >
                {ent?.tier === id ? "Current plan" : `Choose ${p.name}`}
              </button>
            )}
          </section>
        ))}
      </div>
      <h2>Keep going with extra credits</h2>
      <p>
        Extra credits carry over and do not unlock additional models. Enable
        their use in chat when you want to spend them. There is no automatic
        recharge.
      </p>
      <div className="ai-plan-grid">
        {Object.entries(TOPUPS).map(([id, p]) => (
          <section className="ai-plan" key={id}>
            <h3>{p.credits.toLocaleString()} credits</h3>
            <p>${p.dollars} once</p>
            <button
              disabled={busy || !ent?.billingEnabled}
              onClick={() => void buy(id)}
            >
              Buy extra credits
            </button>
          </section>
        ))}
      </div>
      <button
        className="secondary"
        disabled={busy || !ent?.billingEnabled}
        onClick={() => void buy("portal", true)}
      >
        Manage billing
      </button>
    </main>
  );
}
