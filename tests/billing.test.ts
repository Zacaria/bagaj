import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";
import type { TestContext } from "node:test";

type Usage = {
  plan: string;
  billing: { enabled: boolean; cancelAtPeriodEnd: boolean };
  limits: { skills: number; characters: number; files: number };
};
type UserResponse = { user: { id: string } };

async function billingFixture(t: TestContext, env: Record<string, string> = {}) {
  const f = await fixture(t, env);
  f.env.AUTH_ATTEMPT_LIMITER = { limit: async () => ({ success: true }) };
  return {
    ...f,
    async account(email: string) {
      const response = await f.call(
        "/api/auth/sign-up/email",
        "POST",
        { email, password: "Synthetic-password-123", name: email },
        undefined,
        { "CF-Connecting-IP": "192.0.2.1" },
      );
      assert.equal(response.status, 200, await response.clone().text());
      return response.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
    },
  };
}

test("billing availability and checkout gating", async (t) => {
  const f = await billingFixture(t);
  const cookie = await f.account("billing@example.test");
  assert.deepEqual(await (await f.call("/api/plus")).json(), { available: false });
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 404);
  f.env.STRIPE_SECRET_KEY = "sk_test_synthetic";
  f.env.STRIPE_WEBHOOK_SECRET = "whsec_synthetic";
  assert.deepEqual(await (await f.call("/api/plus")).json(), { available: true });
  f.env.PLUS_TESTERS = "other@example.test";
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 404);
  assert.deepEqual(await (await f.call("/api/plus")).json(), { available: false });
});

test("restricted checkout requires a verified matching account", async (t) => {
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_policy",
    STRIPE_WEBHOOK_SECRET: "whsec_policy",
    PLUS_TESTERS: " Billing@example.test ",
  });
  const cookie = await f.account("billing@example.test");
  const original = globalThis.fetch;
  let stripeCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    stripeCalls++;
    if (url.pathname === "/v1/prices") return Response.json({ data: [{ id: "price_policy" }] });
    if (url.pathname === "/v1/checkout/sessions")
      return Response.json({ url: "https://checkout.stripe.test/policy" });
    throw new Error(`Unexpected Stripe path ${url.pathname}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).billing
      .enabled,
    false,
  );
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 404);
  assert.equal(stripeCalls, 0);
  await f.DB.prepare("UPDATE user SET emailVerified=1 WHERE email=?")
    .bind("billing@example.test")
    .run();
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).billing
      .enabled,
    true,
  );
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 200);
  const before = stripeCalls;
  f.env.PLUS_TESTERS = "other@example.test";
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).billing
      .enabled,
    false,
  );
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 404);
  assert.equal(stripeCalls, before);
  await f.DB.prepare("UPDATE user SET emailVerified=0 WHERE email=?")
    .bind("billing@example.test")
    .run();
  f.env.PLUS_TESTERS = " , , ";
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).billing
      .enabled,
    true,
  );
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 200);
});

test("Stripe subscription lifecycle, checkout, sync, and withdrawal", async (t) => {
  const { createHmac } = await import("node:crypto");
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_lifecycle",
    STRIPE_WEBHOOK_SECRET: "whsec_synthetic",
    PLUS_TESTERS: "BILLING@example.test",
  });
  const cookie = await f.account("billing@example.test");
  await f.DB.prepare("UPDATE user SET emailVerified=1 WHERE email=?")
    .bind("billing@example.test")
    .run();
  const other = await f.account("other@example.test");
  const user: UserResponse = await (await f.call("/api/me", "GET", undefined, cookie)).json();
  const now = Math.floor(Date.now() / 1000);
  let sub = {
    id: "sub_synthetic",
    customer: "cus_synthetic",
    status: "active",
    current_period_end: now + 86400,
    cancel_at_period_end: false,
    start_date: now,
    metadata: { userId: user.user.id },
    items: { data: [{ price: { id: "price_synthetic", lookup_key: "bagaj_plus_monthly_eur" } }] },
  };
  const calls: { path: string; method: string; params: URLSearchParams; key: string | null }[] = [];
  let refunded = false;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Stripe-Version"), "2024-06-20");
    const method = init?.method ?? "GET",
      params = method === "GET" ? url.searchParams : new URLSearchParams(String(init?.body ?? ""));
    calls.push({ path: url.pathname, method, params, key: headers.get("Idempotency-Key") });
    if (url.pathname === "/v1/prices") return Response.json({ data: [{ id: "price_synthetic" }] });
    if (url.pathname === "/v1/checkout/sessions" && method === "POST")
      return Response.json({ url: "https://checkout.stripe.test/session" });
    if (url.pathname === "/v1/checkout/sessions/cs_synthetic")
      return Response.json({
        client_reference_id: user.user.id,
        status: "complete",
        subscription: sub,
      });
    if (url.pathname === "/v1/invoices")
      return Response.json({
        data: [
          { id: "in_synthetic", payment_intent: "pi_synthetic", amount_paid: 400 },
          { id: "in_zero", payment_intent: null, amount_paid: 0 },
        ],
      });
    if (url.pathname === "/v1/refunds" && method === "GET")
      return Response.json({ data: refunded ? [{ status: "succeeded" }] : [] });
    if (url.pathname === "/v1/refunds") return Response.json({ id: "re_synthetic" });
    if (url.pathname === "/v1/subscriptions/sub_synthetic") {
      if (method === "POST")
        sub = { ...sub, cancel_at_period_end: params.get("cancel_at_period_end") === "true" };
      if (method === "DELETE") sub = { ...sub, status: "canceled" };
      return Response.json(sub);
    }
    throw new Error(`Unexpected Stripe path ${url.pathname}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const checkout = await f.call("/api/billing/checkout", "POST", {}, cookie);
  assert.deepEqual(await checkout.json(), { url: "https://checkout.stripe.test/session" });
  const sessionCall = calls.find((c) => c.path === "/v1/checkout/sessions");
  assert.ok(sessionCall);
  assert.equal(sessionCall.params.get("line_items[0][price]"), "price_synthetic");
  assert.equal(sessionCall.params.get("subscription_data[metadata][userId]"), user.user.id);
  assert.ok(sessionCall.key);
  assert.equal(sessionCall.params.get("mode"), "subscription");
  assert.equal(sessionCall.params.get("line_items[0][quantity]"), "1");
  assert.equal(sessionCall.params.get("client_reference_id"), user.user.id);
  assert.equal(sessionCall.params.get("customer_email"), "billing@example.test");
  assert.equal(
    sessionCall.params.get("success_url"),
    "http://localhost:8787/settings?plus=welcome&session_id={CHECKOUT_SESSION_ID}",
  );
  assert.equal(sessionCall.params.get("cancel_url"), "http://localhost:8787/settings");
  assert.equal(sessionCall.params.get("locale"), "auto");
  assert.equal(
    sessionCall.params.get("custom_text[submit][message]"),
    "You pay €4 now and every month until you cancel. Cancel any time in Settings. By subscribing you accept the [Bagaj terms](https://bagaj.io/terms).",
  );
  assert.equal(
    (await f.call("/api/billing/sync", "POST", { sessionId: "cs_synthetic" }, other)).status,
    403,
  );
  async function event(type: string, object: unknown, created = now) {
    const raw = JSON.stringify({ type, created, data: { object } });
    const signature = createHmac("sha256", "whsec_synthetic").update(`${now}.${raw}`).digest("hex");
    return (await import("../worker/index")).default.fetch(
      new Request("http://localhost:8787/api/stripe/webhook", {
        method: "POST",
        body: raw,
        headers: { "Stripe-Signature": `t=${now},v1=${signature}` },
      }),
      f.env,
    );
  }
  const oldTimestamp = now - 301;
  const oldRaw = "{}";
  const oldSignature = createHmac("sha256", "whsec_synthetic")
    .update(`${oldTimestamp}.${oldRaw}`)
    .digest("hex");
  const oldRequest = new Request("http://localhost:8787/api/stripe/webhook", {
    method: "POST",
    body: oldRaw,
    headers: { "Stripe-Signature": `t=${oldTimestamp},v1=${oldSignature}` },
  });
  assert.equal(
    (await (await import("../worker/index")).default.fetch(oldRequest, f.env)).status,
    400,
  );
  assert.equal(
    (
      await f.call("/api/stripe/webhook", "POST", {}, undefined, {
        "Stripe-Signature": `t=${now},v1=bad`,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await event("checkout.session.completed", {
        mode: "subscription",
        subscription: sub.id,
        client_reference_id: user.user.id,
      })
    ).status,
    200,
  );
  let usage: Usage = await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  assert.equal(usage.plan, "plus");
  assert.deepEqual(usage.limits, {
    skills: 100,
    characters: 1000000,
    files: 200 * 1024 * 1024,
  });
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 409);
  for (let i = 1; i <= 26; i++)
    assert.equal(
      (
        await f.call(
          `/api/skills/s${i}`,
          "PUT",
          { content: `---\nname: s${i}\ndescription: Test\n---\nx` },
          cookie,
        )
      ).status,
      200,
    );
  // Existing subscriptions remain manageable even after tester access is removed.
  f.env.PLUS_TESTERS = "someone-else@example.test";
  await f.DB.prepare("UPDATE user SET emailVerified=0 WHERE email=?")
    .bind("billing@example.test")
    .run();
  assert.equal((await f.call("/api/billing/cancel", "POST", {}, cookie)).status, 200);
  assert.equal(calls.at(-1)?.params.get("cancel_at_period_end"), "true");
  assert.equal((await f.call("/api/billing/resume", "POST", {}, cookie)).status, 200);
  assert.equal(calls.at(-1)?.params.get("cancel_at_period_end"), "false");
  await event("customer.subscription.updated", { ...sub, cancel_at_period_end: true }, now + 2);
  await event("customer.subscription.deleted", { ...sub, status: "canceled" }, now + 1);
  usage = await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  assert.equal(usage.plan, "plus");
  assert.equal(usage.billing.cancelAtPeriodEnd, true);
  await event("customer.subscription.deleted", { ...sub, status: "canceled" }, now + 3);
  const skills = await f.call("/api/skills", "GET", undefined, cookie);
  assert.equal(skills.status, 200);
  assert.equal(((await skills.json()) as { skills: unknown[] }).skills.length, 26);
  assert.equal(
    (
      await f.call(
        "/api/skills/s27",
        "PUT",
        { content: "---\nname: s27\ndescription: Test\n---\nx" },
        cookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.call(
        "/api/skills/s1",
        "PUT",
        { content: "---\nname: s1\ndescription: Test\n---\n" },
        cookie,
      )
    ).status,
    200,
  );
  sub = { ...sub, status: "active" };
  await event("customer.subscription.updated", sub, now + 4);
  assert.equal(
    (await f.call("/api/billing/sync", "POST", { sessionId: "cs_synthetic" }, cookie)).status,
    200,
  );
  const withdrawn: { refunded: number; withdrawnAt: number } = await (
    await f.call("/api/billing/withdraw", "POST", {}, cookie)
  ).json();
  assert.equal(withdrawn.refunded, 400);
  assert.ok(withdrawn.withdrawnAt);
  const refunds = calls.filter((c) => c.path === "/v1/refunds" && c.method === "POST");
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].key, "withdraw-in_synthetic");
  assert.equal(refunds[0].params.get("payment_intent"), "pi_synthetic");
  assert.equal(
    (
      await f.DB.prepare("SELECT withdrawnAt FROM subscriptions WHERE userId=?")
        .bind(user.user.id)
        .first<{ withdrawnAt: number }>()
    )?.withdrawnAt,
    withdrawn.withdrawnAt,
  );
  await event("customer.subscription.updated", { ...sub, status: "active" }, now + 5);
  sub = { ...sub, status: "active" };
  await f.call("/api/billing/sync", "POST", { sessionId: "cs_synthetic" }, cookie);
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).plan,
    "free",
  );
  assert.equal(calls.find((c) => c.method === "DELETE")?.path, "/v1/subscriptions/sub_synthetic");
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).plan,
    "free",
  );
  assert.equal((await f.call("/api/billing/withdraw", "POST", {}, cookie)).status, 409);
  f.env.PLUS_TESTERS = "BILLING@example.test";
  await f.DB.prepare("UPDATE user SET emailVerified=1 WHERE email=?")
    .bind("billing@example.test")
    .run();
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 200);
  const nextCheckout = calls.filter((c) => c.path === "/v1/checkout/sessions").at(-1);
  assert.ok(nextCheckout);
  assert.equal(nextCheckout.params.get("customer"), "cus_synthetic");
  assert.equal(
    nextCheckout.params.get("subscription_data[metadata][previousSubscriptionId]"),
    "sub_synthetic",
  );
  // A withdrawal retried after the refund went through but the cancellation failed.
  await f.DB.prepare("UPDATE subscriptions SET status='active',withdrawnAt=NULL WHERE userId=?")
    .bind(user.user.id)
    .run();
  refunded = true;
  const deletes = calls.filter((c) => c.method === "DELETE").length;
  const retried = await f.call("/api/billing/withdraw", "POST", {}, cookie);
  assert.equal(retried.status, 200);
  assert.equal(((await retried.json()) as { refunded: number }).refunded, 400);
  assert.equal(calls.filter((c) => c.path === "/v1/refunds" && c.method === "POST").length, 1);
  assert.equal(calls.filter((c) => c.method === "DELETE").length, deletes + 1);
  await f.DB.prepare(
    "UPDATE subscriptions SET status='active',withdrawnAt=NULL,startedAt=? WHERE userId=?",
  )
    .bind(Date.now() - 15 * 86400_000, user.user.id)
    .run();
  const closed = await f.call("/api/billing/withdraw", "POST", {}, cookie);
  assert.equal(closed.status, 409);
  assert.equal(((await closed.json()) as { error: string }).error, "withdrawal_closed");
});

test("subscription identity ordering rejects stale events and delayed sync", async (t) => {
  const { createHmac } = await import("node:crypto");
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_order",
    STRIPE_WEBHOOK_SECRET: "whsec_order",
  });
  const cookie = await f.account("ordering@example.test");
  const user: UserResponse = await (await f.call("/api/me", "GET", undefined, cookie)).json();
  const now = Math.floor(Date.now() / 1000);
  const old = {
    id: "sub_old",
    customer: "cus_same",
    status: "canceled",
    current_period_end: now,
    cancel_at_period_end: false,
    start_date: now - 100,
    metadata: { userId: user.user.id },
    items: { data: [{ price: { id: "price_synthetic", lookup_key: "bagaj_plus_monthly_eur" } }] },
  };
  const fresh = { ...old, id: "sub_new", status: "active", start_date: now - 10 };
  const response = old;
  let release: (() => void) | undefined;
  let arrived: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delay = false;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    // Stale "active" events below concern subscriptions that Stripe has already ended.
    if (url.pathname.startsWith("/v1/subscriptions/")) return Response.json({ status: "canceled" });
    if (delay) {
      const snapshot = response;
      assert.ok(arrived);
      arrived();
      await wait;
      return Response.json({
        client_reference_id: user.user.id,
        status: "complete",
        subscription: snapshot,
      });
    }
    return Response.json({
      client_reference_id: user.user.id,
      status: "complete",
      subscription: response,
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  async function event(sub: object, created: number) {
    const raw = JSON.stringify({
      type: "customer.subscription.updated",
      created,
      data: { object: sub },
    });
    const sig = createHmac("sha256", "whsec_order").update(`${now}.${raw}`).digest("hex");
    return (await import("../worker/index")).default.fetch(
      new Request("http://localhost:8787/api/stripe/webhook", {
        method: "POST",
        body: raw,
        headers: { "Stripe-Signature": `t=${now},v1=${"0".repeat(64)},v1=${sig}` },
      }),
      f.env,
    );
  }
  assert.equal((await event(old, now - 20)).status, 200);
  delay = true;
  const delayed = f.call("/api/billing/sync", "POST", { sessionId: "cs_old" }, cookie);
  await started;
  assert.equal((await event(fresh, now - 5)).status, 200);
  assert.ok(release);
  release();
  await delayed;
  assert.equal(
    (
      await f.DB.prepare("SELECT subscriptionId FROM subscriptions WHERE userId=?")
        .bind(user.user.id)
        .first<{ subscriptionId: string }>()
    )?.subscriptionId,
    "sub_new",
  );
  delay = false;
  await f.call("/api/billing/sync", "POST", { sessionId: "cs_old" }, cookie);
  await event({ ...old, status: "active" }, now - 15);
  assert.equal(
    (
      await f.DB.prepare("SELECT subscriptionId FROM subscriptions WHERE userId=?")
        .bind(user.user.id)
        .first<{ subscriptionId: string }>()
    )?.subscriptionId,
    "sub_new",
  );
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).plan,
    "plus",
  );
  await event({ ...fresh, status: "canceled" }, now + 1);
  const sameSecond = {
    ...fresh,
    id: "sub_next",
    metadata: { userId: user.user.id, previousSubscriptionId: "sub_new" },
  };
  await event(sameSecond, now + 2);
  assert.equal(
    (
      await f.DB.prepare("SELECT subscriptionId FROM subscriptions WHERE userId=?")
        .bind(user.user.id)
        .first<{ subscriptionId: string }>()
    )?.subscriptionId,
    "sub_next",
  );
  await event({ ...fresh, status: "active" }, now + 3);
  assert.equal(
    (
      await f.DB.prepare("SELECT subscriptionId FROM subscriptions WHERE userId=?")
        .bind(user.user.id)
        .first<{ subscriptionId: string }>()
    )?.subscriptionId,
    "sub_next",
  );
});

test("price creation, origin enforcement, and sanitized Stripe errors", async (t) => {
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_price_branch",
    STRIPE_WEBHOOK_SECRET: "whsec_price",
  });
  const cookie = await f.account("price@example.test");
  const original = globalThis.fetch;
  const calls: { path: string; method: string; params: URLSearchParams }[] = [];
  let fail = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    const method = init?.method ?? "GET";
    calls.push({
      path: url.pathname,
      method,
      params: method === "GET" ? url.searchParams : new URLSearchParams(String(init?.body ?? "")),
    });
    if (fail)
      return Response.json(
        { error: { type: "card_error", code: "synthetic_error", message: "sensitive detail" } },
        { status: 402 },
      );
    if (url.pathname === "/v1/prices" && method === "GET") return Response.json({ data: [] });
    if (url.pathname === "/v1/prices") return Response.json({ id: "price_created" });
    return Response.json({ url: "https://checkout.stripe.test/created" });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  assert.equal(
    (await f.call("/api/billing/checkout", "POST", {}, cookie, { origin: "https://evil.example" }))
      .status,
    403,
  );
  assert.equal(calls.length, 0);
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, cookie)).status, 200);
  const price = calls.find((c) => c.path === "/v1/prices" && c.method === "POST");
  assert.ok(price);
  assert.deepEqual(Object.fromEntries(price.params), {
    unit_amount: "400",
    currency: "eur",
    "recurring[interval]": "month",
    "product_data[name]": "Bagaj Plus",
    lookup_key: "bagaj_plus_monthly_eur",
  });
  fail = true;
  const logged: unknown[][] = [];
  const error = console.error;
  console.error = (...args) => {
    logged.push(args);
  };
  try {
    const result = await f.call("/api/billing/checkout", "POST", {}, cookie);
    assert.equal(result.status, 502);
    assert.deepEqual(await result.json(), {
      error: "payment_error",
      message: "The payment service did not answer. Try again.",
    });
    assert.deepEqual(logged, [["Stripe error", "card_error", "synthetic_error"]]);
  } finally {
    console.error = error;
  }
});

test("delayed sync cannot overwrite newer state of the same subscription", async (t) => {
  const { upsertSubscription, subscriptionFor } = await import("../worker/billing");
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_same",
    STRIPE_WEBHOOK_SECRET: "whsec_same",
  });
  const cookie = await f.account("same@example.test");
  const user: UserResponse = await (await f.call("/api/me", "GET", undefined, cookie)).json();
  const now = Math.floor(Date.now() / 1000);
  const sub = {
    id: "sub_same",
    customer: "cus_same",
    status: "active",
    start_date: now,
    current_period_end: now + 100,
    cancel_at_period_end: false,
    metadata: { userId: user.user.id },
    items: { data: [{ price: { id: "price_synthetic", lookup_key: "bagaj_plus_monthly_eur" } }] },
  };
  await upsertSubscription(f.env, sub, undefined, now);
  let release!: () => void;
  let arrived!: () => void;
  const started = new Promise<void>((r) => {
    arrived = r;
  });
  const wait = new Promise<void>((r) => {
    release = r;
  });
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    arrived();
    await wait;
    return Response.json({
      client_reference_id: user.user.id,
      status: "complete",
      subscription: sub,
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const sync = f.call("/api/billing/sync", "POST", { sessionId: "cs_same" }, cookie);
  await started;
  await upsertSubscription(f.env, { ...sub, cancel_at_period_end: true }, undefined, now + 1);
  release();
  await sync;
  assert.equal((await subscriptionFor(f.DB, user.user.id))?.cancelAtPeriodEnd, 1);
});

test("shared Stripe account: foreign events are ignored and a duplicate subscription is refunded and cancelled", async (t) => {
  const { createHmac } = await import("node:crypto");
  const f = await billingFixture(t, {
    STRIPE_SECRET_KEY: "sk_test_dup",
    STRIPE_WEBHOOK_SECRET: "whsec_dup",
  });
  const cookie = await f.account("dup@example.test");
  const user: UserResponse = await (await f.call("/api/me", "GET", undefined, cookie)).json();
  const now = Math.floor(Date.now() / 1000);
  const plus = { data: [{ price: { id: "price_plus", lookup_key: "bagaj_plus_monthly_eur" } }] };
  const mk = (id: string, customer: string, start: number, userId = user.user.id) => ({
    id,
    customer,
    status: "active",
    current_period_end: start + 2592000,
    cancel_at_period_end: false,
    start_date: start,
    metadata: { userId },
    items: plus,
  });
  const stripeSubs: Record<string, ReturnType<typeof mk>> = {
    sub_A: mk("sub_A", "cus_A", now),
    sub_B: mk("sub_B", "cus_B", now + 5),
  };
  const calls: { path: string; method: string; key: string | null }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== "api.stripe.com") return original(input, init);
    const method = init?.method ?? "GET";
    calls.push({
      path: url.pathname,
      method,
      key: new Headers(init?.headers).get("Idempotency-Key"),
    });
    if (url.pathname === "/v1/invoices") {
      assert.equal(url.searchParams.get("subscription"), "sub_B");
      return Response.json({ data: [{ id: "in_B", payment_intent: "pi_B", amount_paid: 400 }] });
    }
    if (url.pathname === "/v1/refunds" && method === "GET") return Response.json({ data: [] });
    if (url.pathname === "/v1/refunds") return Response.json({ id: "re_B" });
    const sub = stripeSubs[url.pathname.replace("/v1/subscriptions/", "")];
    if (sub) {
      if (method === "DELETE") sub.status = "canceled";
      return Response.json(sub);
    }
    throw new Error(`Unexpected Stripe path ${method} ${url.pathname}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  async function event(type: string, object: unknown, created = now) {
    const raw = JSON.stringify({ type, created, data: { object } });
    const sig = createHmac("sha256", "whsec_dup").update(`${now}.${raw}`).digest("hex");
    return (await import("../worker/index")).default.fetch(
      new Request("http://localhost:8787/api/stripe/webhook", {
        method: "POST",
        body: raw,
        headers: { "Stripe-Signature": `t=${now},v1=${sig}` },
      }),
      f.env,
    );
  }
  const rows = async () =>
    (
      await f.DB.prepare("SELECT subscriptionId,status FROM subscriptions").all<{
        subscriptionId: string;
        status: string;
      }>()
    ).results;
  const plan = async () =>
    ((await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage).plan;

  // Another product on the shared account: unknown user, or a Bagaj user id on a foreign price.
  const foreignUser = mk("sub_X", "cus_X", now, "calmly_user_123");
  assert.equal((await event("customer.subscription.created", foreignUser)).status, 200);
  const foreignPrice = {
    ...mk("sub_Y", "cus_Y", now),
    items: { data: [{ price: { id: "price_other", lookup_key: "calmly_monthly" } }] },
  };
  assert.equal((await event("customer.subscription.updated", foreignPrice)).status, 200);
  assert.equal(
    (
      await event("checkout.session.completed", {
        mode: "subscription",
        subscription: "sub_X",
        client_reference_id: "calmly_user_123",
      })
    ).status,
    200,
  );
  assert.deepEqual(await rows(), []);
  assert.equal(calls.length, 0);
  assert.equal(await plan(), "free");

  // Two checkouts opened in two tabs, both paid.
  assert.equal((await event("customer.subscription.created", stripeSubs.sub_A)).status, 200);
  assert.equal(
    (await event("customer.subscription.created", stripeSubs.sub_B, now + 5)).status,
    200,
  );
  assert.deepEqual(await rows(), [{ subscriptionId: "sub_A", status: "active" }]);
  const refund = calls.find((c) => c.path === "/v1/refunds" && c.method === "POST");
  assert.equal(refund?.key, "duplicate-in_B");
  assert.deepEqual(
    calls.filter((c) => c.method === "DELETE").map((c) => c.path),
    ["/v1/subscriptions/sub_B"],
  );
  assert.ok(
    calls.findIndex((c) => c.method === "POST" && c.path === "/v1/refunds") <
      calls.findIndex((c) => c.method === "DELETE"),
  );

  // Later events about the cancelled duplicate change nothing and call nothing new.
  const before = calls.length;
  await event("customer.subscription.updated", { ...stripeSubs.sub_B, status: "active" }, now + 6);
  await event("customer.subscription.deleted", stripeSubs.sub_B, now + 7);
  assert.equal(calls.filter((c) => c.method !== "GET").length, 2);
  assert.ok(calls.slice(before).every((c) => c.method === "GET"));
  assert.deepEqual(await rows(), [{ subscriptionId: "sub_A", status: "active" }]);
  assert.equal(await plan(), "plus");

  // The kept subscription can still be cancelled from Settings.
  assert.equal((await f.call("/api/billing/cancel", "POST", {}, cookie)).status, 200);
  assert.ok(calls.some((c) => c.path === "/v1/subscriptions/sub_A" && c.method === "POST"));
});
