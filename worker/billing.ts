import type { Env } from "./index";
import { DomainError } from "./skills";
import { emailList, getUsage, planFor, selfHosted, type Plan } from "./plans";

const fortnight = 14 * 86400_000;
const active = (status: string) => ["active", "trialing", "past_due"].includes(status);
export const billingEnabled = (env: Env) =>
  !selfHosted(env) && !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
export function canCheckout(env: Env, user: { email: string; emailVerified: boolean }, plan: Plan) {
  const testers = emailList(env.PLUS_TESTERS);
  return (
    billingEnabled(env) &&
    plan !== "unlimited" &&
    (!testers.length || (user.emailVerified === true && testers.includes(user.email.toLowerCase())))
  );
}
export interface SubscriptionRow {
  userId: string;
  customerId: string;
  subscriptionId: string;
  status: string;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: number;
  startedAt: number;
  withdrawnAt: number | null;
  lastEventAt: number;
  updatedAt: number;
}
type StripeSubscription = {
  id: string;
  customer: string | { id: string };
  status: string;
  current_period_end: number;
  cancel_at_period_end: boolean;
  start_date: number;
  metadata?: { userId?: string; previousSubscriptionId?: string };
  items?: { data?: { price?: { lookup_key?: string | null } }[] };
};
const PRICE_KEY = "bagaj_plus_monthly_eur";
// The Stripe account is shared with other HaveSomeCode products: only the Plus price is ours.
const isPlus = (sub: StripeSubscription) =>
  !!sub.items?.data?.some((item) => item.price?.lookup_key === PRICE_KEY);
const knownUser = async (db: D1Database, id: unknown) =>
  typeof id === "string" && !!(await db.prepare("SELECT 1 FROM user WHERE id=?").bind(id).first());
export const subscriptionFor = (db: D1Database, userId: string) =>
  db.prepare("SELECT * FROM subscriptions WHERE userId=?").bind(userId).first<SubscriptionRow>();
export async function billingUsage(
  env: Env,
  user: { id: string; email: string; emailVerified: boolean },
) {
  const row = await subscriptionFor(env.DB, user.id);
  const usage = await getUsage(env, user.id);
  return {
    ...usage,
    billing: {
      enabled: canCheckout(env, user, usage.plan),
      status: row?.status ?? null,
      currentPeriodEnd: row?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: row ? !!row.cancelAtPeriodEnd : null,
      withdrawUntil:
        row && active(row.status) && !row.withdrawnAt && Date.now() < row.startedAt + fortnight
          ? row.startedAt + fortnight
          : null,
    },
  };
}
async function stripe<T>(
  env: Env,
  path: string,
  method = "GET",
  params?: Record<string, string>,
  idempotency?: string,
): Promise<T> {
  const data = new URLSearchParams(params);
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && data.size ? `?${data}` : ""}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        "Stripe-Version": "2024-06-20",
        ...(method !== "GET" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(idempotency ? { "Idempotency-Key": idempotency } : {}),
      },
      ...(method === "POST" ? { body: data.toString() } : {}),
    });
  } catch {
    console.error("Stripe error", "network_error");
    throw new DomainError(502, "payment_error", "The payment service did not answer. Try again.");
  }
  if (!response.ok) {
    const result = (await response.json().catch(() => ({}))) as {
      error?: { type?: string; code?: string };
    };
    console.error("Stripe error", result.error?.type ?? "unknown", result.error?.code ?? "unknown");
    throw new DomainError(502, "payment_error", "The payment service did not answer. Try again.");
  }
  return response.json() as Promise<T>;
}
let priceCache: { key: string; id: string } | undefined;
async function ensurePrice(env: Env) {
  if (priceCache && priceCache.key === env.STRIPE_SECRET_KEY) return priceCache.id;
  const prices = await stripe<{ data: { id: string }[] }>(env, "prices", "GET", {
    "lookup_keys[]": PRICE_KEY,
    active: "true",
  });
  const price =
    prices.data[0] ??
    (await stripe<{ id: string }>(env, "prices", "POST", {
      unit_amount: "400",
      currency: "eur",
      "recurring[interval]": "month",
      "product_data[name]": "Bagaj Plus",
      lookup_key: PRICE_KEY,
    }));
  priceCache = { key: env.STRIPE_SECRET_KEY as string, id: price.id };
  return price.id;
}
export async function upsertSubscription(
  env: Env,
  sub: StripeSubscription,
  fallbackUser?: string,
  eventAt = 0,
  expected?: SubscriptionRow | null,
) {
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const existing = await env.DB.prepare(
    "SELECT * FROM subscriptions WHERE subscriptionId=? OR customerId=? LIMIT 1",
  )
    .bind(sub.id, customer)
    .first<SubscriptionRow>();
  const userId = sub.metadata?.userId || fallbackUser || existing?.userId;
  if (!userId || (existing && existing.userId !== userId)) return;
  if (!isPlus(sub) || !(await knownUser(env.DB, userId))) return;
  // Stripe timestamps have second precision. The predecessor metadata binds a same-second
  // replacement to the subscription from which checkout was started. The optional snapshot
  // also prevents an in-flight API response from replacing state that changed meanwhile.
  await env.DB.prepare(
    `INSERT INTO subscriptions(userId,customerId,subscriptionId,status,currentPeriodEnd,cancelAtPeriodEnd,startedAt,withdrawnAt,lastEventAt,updatedAt)
    VALUES(?,?,?,?,?,?,?,NULL,?,?) ON CONFLICT(userId) DO UPDATE SET customerId=excluded.customerId,subscriptionId=excluded.subscriptionId,status=excluded.status,currentPeriodEnd=excluded.currentPeriodEnd,cancelAtPeriodEnd=excluded.cancelAtPeriodEnd,startedAt=excluded.startedAt,withdrawnAt=CASE WHEN subscriptions.subscriptionId != excluded.subscriptionId THEN NULL ELSE subscriptions.withdrawnAt END,lastEventAt=MAX(subscriptions.lastEventAt,excluded.lastEventAt),updatedAt=excluded.updatedAt
    WHERE (excluded.lastEventAt=0 OR excluded.lastEventAt>=subscriptions.lastEventAt)
      AND ((excluded.subscriptionId=subscriptions.subscriptionId AND subscriptions.withdrawnAt IS NULL)
        OR (excluded.subscriptionId!=subscriptions.subscriptionId AND
          subscriptions.status NOT IN ('active','trialing','past_due') AND
          (excluded.startedAt>subscriptions.startedAt OR (excluded.startedAt=subscriptions.startedAt AND ?=subscriptions.subscriptionId))))
      AND (?=0 OR (subscriptions.subscriptionId IS ? AND subscriptions.updatedAt IS ? AND subscriptions.lastEventAt IS ? AND subscriptions.status IS ? AND subscriptions.customerId IS ? AND subscriptions.startedAt IS ? AND subscriptions.currentPeriodEnd IS ? AND subscriptions.cancelAtPeriodEnd IS ? AND subscriptions.withdrawnAt IS ?))`,
  )
    .bind(
      userId,
      customer,
      sub.id,
      sub.status,
      sub.current_period_end * 1000,
      sub.cancel_at_period_end ? 1 : 0,
      sub.start_date * 1000,
      eventAt,
      Date.now(),
      sub.metadata?.previousSubscriptionId ?? null,
      expected === undefined ? 0 : 1,
      expected?.subscriptionId ?? null,
      expected?.updatedAt ?? null,
      expected?.lastEventAt ?? null,
      expected?.status ?? null,
      expected?.customerId ?? null,
      expected?.startedAt ?? null,
      expected?.currentPeriodEnd ?? null,
      expected?.cancelAtPeriodEnd ?? null,
      expected?.withdrawnAt ?? null,
    )
    .run();
  // A user holds one subscription. Checkout refuses a second one, but two sessions opened
  // before paying (two tabs) can both complete: keep the stored one, refund and end the other.
  const kept = await subscriptionFor(env.DB, userId);
  if (kept && kept.subscriptionId !== sub.id && active(kept.status) && active(sub.status))
    await cancelDuplicate(env, sub.id);
}
async function cancelDuplicate(env: Env, subscriptionId: string) {
  const path = `subscriptions/${encodeURIComponent(subscriptionId)}`;
  // Events can arrive late or twice: act on the subscription's current state only.
  if (!active((await stripe<StripeSubscription>(env, path)).status)) return;
  console.error("Duplicate Plus subscription refunded and cancelled");
  await refundPaidInvoices(env, subscriptionId, "duplicate");
  await stripe(env, path, "DELETE");
}
// Refunds every paid invoice of a subscription once; a payment already refunded (an earlier
// attempt that failed before cancelling) is counted, not refunded again.
async function refundPaidInvoices(env: Env, subscriptionId: string, reason: string) {
  const invoices = await stripe<{
    data: { id: string; payment_intent: string | { id: string } | null; amount_paid: number }[];
  }>(env, "invoices", "GET", { subscription: subscriptionId, status: "paid", limit: "10" });
  let total = 0;
  for (const invoice of invoices.data) {
    if (!invoice.payment_intent || invoice.amount_paid <= 0) continue;
    const paymentIntent =
      typeof invoice.payment_intent === "string"
        ? invoice.payment_intent
        : invoice.payment_intent.id;
    const refunds = await stripe<{ data: { status: string }[] }>(env, "refunds", "GET", {
      payment_intent: paymentIntent,
      limit: "10",
    });
    if (!refunds.data.some((refund) => !["failed", "canceled"].includes(refund.status)))
      await stripe(
        env,
        "refunds",
        "POST",
        { payment_intent: paymentIntent },
        `${reason}-${invoice.id}`,
      );
    total += invoice.amount_paid;
  }
  return total;
}
const unavailable = () => new DomainError(404, "plus_unavailable", "Plus is not available yet.");
export async function billingAction(
  env: Env,
  user: { id: string; email: string; emailVerified: boolean },
  action: string,
  body: Record<string, unknown>,
) {
  if (!billingEnabled(env)) throw unavailable();
  const row = await subscriptionFor(env.DB, user.id);
  if (action === "checkout") {
    if (!canCheckout(env, user, await planFor(env, user.id))) throw unavailable();
    if (row && active(row.status))
      throw new DomainError(409, "already_plus", "You already have Plus.");
    const session = await stripe<{ url: string }>(
      env,
      "checkout/sessions",
      "POST",
      {
        mode: "subscription",
        "line_items[0][price]": await ensurePrice(env),
        "line_items[0][quantity]": "1",
        client_reference_id: user.id,
        "subscription_data[metadata][userId]": user.id,
        ...(row
          ? { "subscription_data[metadata][previousSubscriptionId]": row.subscriptionId }
          : {}),
        ...(row ? { customer: row.customerId } : { customer_email: user.email }),
        success_url: env.APP_ORIGIN + "/settings?plus=welcome&session_id={CHECKOUT_SESSION_ID}",
        cancel_url: env.APP_ORIGIN + "/settings",
        locale: "auto",
        "custom_text[submit][message]":
          "You pay €4 now and every month until you cancel. Cancel any time in Settings. By subscribing you accept the [Bagaj terms](https://bagaj.io/terms).",
      },
      crypto.randomUUID(),
    );
    return { url: session.url };
  }
  if (action === "sync") {
    if (typeof body.sessionId !== "string" || !/^cs_[A-Za-z0-9_]+$/.test(body.sessionId))
      throw new DomainError(400, "invalid_request", "Invalid session.");
    const session = await stripe<{
      client_reference_id: string;
      status: string;
      subscription: StripeSubscription;
    }>(env, `checkout/sessions/${encodeURIComponent(body.sessionId)}`, "GET", {
      "expand[]": "subscription",
    });
    if (
      session.client_reference_id !== user.id ||
      session.status !== "complete" ||
      !session.subscription ||
      typeof session.subscription !== "object" ||
      (session.subscription.metadata?.userId && session.subscription.metadata.userId !== user.id)
    )
      throw new DomainError(403, "forbidden", "Invalid checkout session.");
    await upsertSubscription(env, session.subscription, user.id, 0, row);
    return billingUsage(env, user);
  }
  if (action === "withdraw") {
    if (!row || !active(row.status) || row.withdrawnAt || Date.now() >= row.startedAt + fortnight)
      throw new DomainError(
        409,
        "withdrawal_closed",
        "The 14-day withdrawal period has ended. You can still cancel Plus.",
      );
    const total = await refundPaidInvoices(env, row.subscriptionId, "withdraw");
    await stripe<StripeSubscription>(
      env,
      `subscriptions/${encodeURIComponent(row.subscriptionId)}`,
      "DELETE",
    );
    const now = Date.now();
    // Record the terminal state and withdrawal together, so a concurrent webhook cannot
    // leave the withdrawn subscription active between two writes.
    await env.DB.prepare(
      "UPDATE subscriptions SET status='canceled',cancelAtPeriodEnd=0,withdrawnAt=?,updatedAt=? WHERE userId=? AND subscriptionId=?",
    )
      .bind(now, now, user.id, row.subscriptionId)
      .run();
    return { refunded: total, currency: "eur", withdrawnAt: now };
  }
  if (action === "cancel" || action === "resume") {
    if (!row || !active(row.status))
      throw new DomainError(409, "no_subscription", "No active subscription.");
    const sub = await stripe<StripeSubscription>(
      env,
      `subscriptions/${encodeURIComponent(row.subscriptionId)}`,
      "POST",
      { cancel_at_period_end: action === "cancel" ? "true" : "false" },
    );
    await upsertSubscription(env, sub, user.id, 0, row);
    return billingUsage(env, user);
  }
  throw new DomainError(404, "not_found", "Endpoint not found.");
}
export async function webhook(request: Request, env: Env) {
  if (!billingEnabled(env)) return new Response(null, { status: 404 });
  const raw = await request.text(),
    signature = request.headers.get("Stripe-Signature") ?? "";
  const parts = signature.split(",").map((p) => p.trim().split("="));
  const time = parts.find(([k]) => k === "t")?.[1] ?? "";
  if (!/^\d+$/.test(time) || Math.abs(Date.now() / 1000 - Number(time)) > 300)
    return new Response(null, { status: 400 });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET as string),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${time}.${raw}`)),
  );
  const valid = parts
    .filter(([k]) => k === "v1")
    .some(([, v]) => {
      if (!/^[a-fA-F0-9]{64}$/.test(v ?? "")) return false;
      let diff = 0;
      for (let i = 0; i < digest.length; i++)
        diff |= digest[i] ^ parseInt(v.slice(i * 2, i * 2 + 2), 16);
      return diff === 0;
    });
  if (!valid) return new Response(null, { status: 400 });
  try {
    const event = JSON.parse(raw) as {
      type: string;
      created: number;
      data: {
        object: StripeSubscription & {
          mode: string;
          subscription: string | { id: string };
          client_reference_id: string;
        };
      };
    };
    if (event.type === "checkout.session.completed" && event.data.object.mode === "subscription") {
      const session = event.data.object;
      const id =
        typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      if (id && (await knownUser(env.DB, session.client_reference_id)))
        await upsertSubscription(
          env,
          await stripe<StripeSubscription>(env, `subscriptions/${encodeURIComponent(id)}`),
          session.client_reference_id,
          event.created,
        );
    } else if (
      [
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
      ].includes(event.type)
    )
      await upsertSubscription(env, event.data.object, undefined, event.created);
    return Response.json({ received: true });
  } catch (e) {
    if (e instanceof DomainError)
      return Response.json({ error: e.code, message: e.message }, { status: e.status });
    return new Response(null, { status: e instanceof SyntaxError ? 400 : 500 });
  }
}
