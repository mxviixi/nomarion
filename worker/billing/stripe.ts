import { TOPUPS } from "../../shared/ai/catalog";
import { ApiError, rpc, trusted, uuid, type Env } from "../platform";

type StripeObject = {
  id: string;
  url?: string;
  customer?: string;
  subscription?: string;
  payment_intent?: string;
  status?: string;
  payment_status?: string;
  mode?: string;
  amount_total?: number;
  currency?: string;
  metadata?: Record<string, string>;
  current_period_start?: number;
  current_period_end?: number;
  latest_invoice?: { id: string; status: string };
  items?: {
    data: {
      price: { id: string };
      current_period_start: number;
      current_period_end: number;
    }[];
  };
  parent?: { subscription_details?: { subscription: string } };
  data?: StripeObject[];
};
export function billingReady(env: Env) {
  // Sales are locked for the production pilot, even if a flag or key is
  // accidentally configured. Existing billing code can only run locally in test mode.
  const localSandbox = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(
    env.APP_ORIGIN ?? "",
  );
  return (
    localSandbox &&
    env.BILLING_ENABLED === "true" &&
    Boolean(
      env.STRIPE_SECRET_KEY?.startsWith("sk_test_") &&
      env.STRIPE_WEBHOOK_SECRET,
    )
  );
}
async function stripe(
  env: Env,
  path: string,
  params?: Record<string, string>,
  idempotency?: string,
): Promise<StripeObject> {
  if (!billingReady(env)) throw new ApiError("BILLING_NOT_CONFIGURED", 503);
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Stripe-Version": "2025-08-27.basil",
      ...(params
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : {}),
      ...(idempotency ? { "Idempotency-Key": idempotency } : {}),
    },
    body: params ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError("PAYMENT_UNAVAILABLE", 503);
  return response.json();
}
export async function checkout(
  env: Env,
  user: string,
  selection: unknown,
  requestId: unknown,
  portal = false,
) {
  if (!billingReady(env)) throw new ApiError("BILLING_NOT_CONFIGURED", 503);
  uuid(requestId);
  const ledger = trusted(env);
  await rpc(ledger, "ai_entitlements", { p_user: user });
  const account = await ledger
    .from("ai_accounts")
    .select("customer_id,subscription_id")
    .eq("user_id", user)
    .single();
  if (account.error) throw new ApiError("REQUEST_FAILED");
  let customer = account.data.customer_id as string | null;
  if (!customer) {
    customer = (
      await stripe(
        env,
        "customers",
        { "metadata[nomarion_user]": user },
        `nomarion-customer-${user}`,
      )
    ).id;
    const saved = await ledger
      .from("ai_accounts")
      .update({ customer_id: customer })
      .eq("user_id", user);
    if (saved.error) throw new ApiError("REQUEST_FAILED");
  }
  const origin = env.APP_ORIGIN ?? "https://nomarion.com";
  if (portal)
    return stripe(env, "billing_portal/sessions", {
      customer,
      return_url: `${origin}/ai/billing`,
    });
  const plans: Record<string, string | undefined> = {
    premium: env.STRIPE_PRICE_PREMIUM,
    max: env.STRIPE_PRICE_MAX,
    small: env.STRIPE_PRICE_TOPUP_SMALL,
    medium: env.STRIPE_PRICE_TOPUP_MEDIUM,
    large: env.STRIPE_PRICE_TOPUP_LARGE,
  };
  if (
    typeof selection !== "string" ||
    !Object.hasOwn(plans, selection) ||
    !plans[selection]
  )
    throw new ApiError("BILLING_NOT_CONFIGURED");
  const subscription = selection === "premium" || selection === "max";
  if (subscription) {
    const existing = await stripe(
      env,
      `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`,
    );
    if (
      existing.data?.some(
        (s) => !["canceled", "incomplete_expired"].includes(s.status ?? ""),
      )
    )
      throw new ApiError("USE_BILLING_PORTAL");
  }
  const params: Record<string, string> = {
    customer,
    mode: subscription ? "subscription" : "payment",
    "line_items[0][price]": plans[selection]!,
    "line_items[0][quantity]": "1",
    success_url: `${origin}/ai/billing?payment=pending`,
    cancel_url: `${origin}/ai/billing`,
    "metadata[nomarion_user]": user,
    "metadata[selection]": selection,
    "metadata[catalog]": "2026-09-12-v1",
  };
  if (subscription) params["subscription_data[metadata][nomarion_user]"] = user;
  else {
    params["payment_intent_data[metadata][nomarion_user]"] = user;
    params["payment_intent_data[metadata][selection]"] = selection;
  }
  return stripe(
    env,
    "checkout/sessions",
    params,
    subscription
      ? `nomarion-sub-${user}-${new Date().toISOString().slice(0, 10)}`
      : `nomarion-pack-${user}-${requestId}`,
  );
}

export async function verifySignature(
  raw: string,
  signature: string,
  secret: string,
  now = Date.now(),
) {
  const entries = signature.split(",").map((part) => part.split("="));
  const timestamp = entries.find(([k]) => k === "t")?.[1];
  if (
    !timestamp ||
    !/^\d+$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300
  )
    throw new ApiError("INVALID_SIGNATURE", 400);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const payload = new TextEncoder().encode(`${timestamp}.${raw}`);
  for (const [kind, value] of entries) {
    if (kind !== "v1" || !/^[0-9a-f]{64}$/.test(value ?? "")) continue;
    const bytes = Uint8Array.from(value.match(/../g)!, (n) => parseInt(n, 16));
    if (await crypto.subtle.verify("HMAC", key, bytes, payload)) return;
  }
  throw new ApiError("INVALID_SIGNATURE", 400);
}
export async function webhook(request: Request, env: Env) {
  if (!billingReady(env)) throw new ApiError("BILLING_NOT_CONFIGURED", 503);
  if (Number(request.headers.get("content-length")) > 1000000)
    throw new ApiError("REQUEST_TOO_LARGE", 413);
  const raw = await request.text();
  if (raw.length > 1000000) throw new ApiError("REQUEST_TOO_LARGE", 413);
  await verifySignature(
    raw,
    request.headers.get("stripe-signature") ?? "",
    env.STRIPE_WEBHOOK_SECRET!,
  );
  const event = JSON.parse(raw) as {
    id: string;
    type: string;
    created: number;
    livemode: boolean;
    data: { object: StripeObject };
  };
  if (event.livemode) throw new ApiError("LIVE_BILLING_DISABLED");
  const ledger = trusted(env);
  const object = event.data.object;
  const base = {
    p_event: event.id,
    p_source: object.id,
    p_amount: 0,
    p_tier: null,
    p_start: null,
    p_end: null,
    p_customer: null,
    p_subscription: null,
    p_version: event.created,
    p_reverse: false,
  };
  if (
    [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
    ].includes(event.type)
  ) {
    const session = await stripe(
      env,
      `checkout/sessions/${encodeURIComponent(object.id)}`,
    );
    if (session.mode !== "payment" || session.payment_status !== "paid") return;
    const user = uuid(session.metadata?.nomarion_user);
    const selection = session.metadata?.selection as keyof typeof TOPUPS;
    const pack = Object.hasOwn(TOPUPS, selection) ? TOPUPS[selection] : null;
    if (
      !pack ||
      session.amount_total !== pack.dollars * 100 ||
      session.currency !== "usd" ||
      !session.payment_intent
    )
      throw new ApiError("INVALID_PAYMENT");
    // Refunded/disputed payments cannot be regranted by a late success event.
    const payment = (await stripe(
      env,
      `payment_intents/${session.payment_intent}?expand[]=latest_charge`,
    )) as StripeObject & {
      latest_charge?: {
        refunded: boolean;
        amount_refunded: number;
        disputed: boolean;
      };
    };
    if (
      payment.latest_charge?.refunded ||
      payment.latest_charge?.amount_refunded ||
      payment.latest_charge?.disputed
    )
      return;
    await rpc(ledger, "ai_billing_apply", {
      ...base,
      p_user: user,
      p_source: session.payment_intent,
      p_amount: pack.credits * 1000,
      p_customer: session.customer,
    });
  } else if (
    event.type.startsWith("customer.subscription.") ||
    event.type.startsWith("invoice.")
  ) {
    const subId = event.type.startsWith("customer.subscription.")
      ? object.id
      : object.parent?.subscription_details?.subscription;
    if (!subId) return;
    const sub = await stripe(
      env,
      `subscriptions/${encodeURIComponent(subId)}?expand[]=latest_invoice`,
    );
    const user = uuid(sub.metadata?.nomarion_user);
    const item = sub.items?.data[0];
    const tier =
      item?.price.id === env.STRIPE_PRICE_MAX
        ? "max"
        : item?.price.id === env.STRIPE_PRICE_PREMIUM
          ? "premium"
          : null;
    const paid =
      sub.status === "active" &&
      sub.latest_invoice?.status === "paid" &&
      tier &&
      item;
    if (!paid) return; // Existing paid period expires naturally; failed renewal grants nothing.
    await rpc(ledger, "ai_billing_apply", {
      ...base,
      p_user: user,
      p_source: sub.latest_invoice!.id,
      p_tier: tier,
      p_start: new Date(item.current_period_start * 1000).toISOString(),
      p_end: new Date(item.current_period_end * 1000).toISOString(),
      p_customer: sub.customer,
      p_subscription: sub.id,
    });
  } else if (
    event.type === "charge.refunded" ||
    event.type === "charge.dispute.created"
  ) {
    let paymentId = object.payment_intent;
    if (!paymentId) return;
    const payment = await stripe(
      env,
      `payment_intents/${encodeURIComponent(paymentId)}`,
    );
    if (!payment.metadata?.nomarion_user) return;
    await rpc(ledger, "ai_billing_apply", {
      ...base,
      p_user: uuid(payment.metadata.nomarion_user),
      p_source: paymentId,
      p_reverse: true,
    });
  }
}
