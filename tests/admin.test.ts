import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";

type Grant = { email: string; createdAt: number };
type Usage = {
  plan: string;
  limits: { skills: number | null; characters: number | null; files: number | null };
  skills: number;
  characters: number;
  billing: { enabled: boolean };
};

const content = (name: string, body = "x") => `---\nname: ${name}\ndescription: Test\n---\n${body}`;

test("verified admins manage grants and verified recipients have unlimited usage", async (t) => {
  const f = await fixture(t, {
    ADMIN_EMAILS: " Admin@example.test ",
    STRIPE_SECRET_KEY: "sk_test_synthetic",
    STRIPE_WEBHOOK_SECRET: "whsec_synthetic",
  });
  const verify = (email: string) =>
    f.DB.prepare("UPDATE user SET emailVerified=1 WHERE email=?").bind(email).run();
  const admin = await f.account("admin@example.test");
  const other = await f.account("other@example.test");
  const granted = await f.account("granted@example.test");
  const me = async (cookie: string) =>
    (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
      user: { id: string; admin: boolean };
    };
  assert.equal((await me(admin)).user.admin, false);
  assert.equal((await me(other)).user.admin, false);
  await verify("other@example.test");
  for (const cookie of [admin, other]) {
    for (const [path, method, body] of [
      ["/api/admin/grants", "GET", undefined],
      ["/api/admin/grants", "POST", { email: "x@example.test" }],
      ["/api/admin/grants/x%40example.test", "DELETE", undefined],
    ] as const) {
      const r = await f.call(path, method, body, cookie);
      assert.equal(r.status, 403);
      assert.equal(((await r.json()) as { error: string }).error, "forbidden");
    }
  }
  await verify("admin@example.test");
  assert.equal((await me(admin)).user.admin, true);
  for (const email of [null, "invalid", "a".repeat(254) + "@x"]) {
    const r = await f.call("/api/admin/grants", "POST", { email }, admin);
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { error: string }).error, "invalid_email");
  }
  const added: { grant: Grant } = await (
    await f.call("/api/admin/grants", "POST", { email: " Granted@Example.test " }, admin)
  ).json();
  assert.equal(added.grant.email, "granted@example.test");
  assert.equal(typeof added.grant.createdAt, "number");
  assert.deepEqual(
    (
      (await (await f.call("/api/admin/grants", "GET", undefined, admin)).json()) as {
        grants: Grant[];
      }
    ).grants,
    [added.grant],
  );
  assert.deepEqual(
    (
      (await (
        await f.call("/api/admin/grants", "POST", { email: "GRANTED@example.test" }, admin)
      ).json()) as { grant: Grant }
    ).grant,
    added.grant,
  );
  const usage = async (cookie: string) =>
    (await (await f.call("/api/usage", "GET", undefined, cookie)).json()) as Usage;
  const save = (cookie: string, name: string, body = "x") =>
    f.call(`/api/skills/${name}`, "PUT", { content: content(name, body) }, cookie);
  assert.equal((await save(granted, "a", "a".repeat(60000))).status, 200);
  assert.equal((await save(granted, "b", "b".repeat(60000))).status, 200);
  assert.equal((await save(granted, "c", "c".repeat(60000))).status, 409);
  assert.equal((await usage(granted)).plan, "free");
  assert.deepEqual((await usage(granted)).limits, {
    skills: 25,
    characters: 150000,
    files: 20 * 1024 * 1024,
  });
  await verify("granted@example.test");
  assert.equal((await save(granted, "c", "c".repeat(60000))).status, 200);
  for (let i = 1; i <= 30; i++) assert.equal((await save(granted, `s${i}`)).status, 200);
  const u = await usage(granted);
  assert.equal(u.plan, "unlimited");
  assert.equal(u.skills, 33);
  assert.ok(u.characters > 180000);
  assert.deepEqual(u.limits, { skills: null, characters: null, files: null });
  assert.equal(u.billing.enabled, false);
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, granted)).status, 404);
  assert.equal((await usage(other)).plan, "free");
  assert.deepEqual((await usage(other)).limits, {
    skills: 25,
    characters: 150000,
    files: 20 * 1024 * 1024,
  });
  assert.equal(
    (await f.call("/api/admin/grants/GRANTED%40example.test", "DELETE", undefined, admin)).status,
    200,
  );
  assert.equal((await usage(granted)).plan, "free");
  const user = (await me(granted)).user;
  await f.DB.prepare(
    "INSERT INTO subscriptions(userId,customerId,subscriptionId,status,currentPeriodEnd,startedAt,updatedAt) VALUES (?,?,?,'active',?,?,?)",
  )
    .bind(user.id, "cus_synthetic", "sub_synthetic", Date.now() + 100000, Date.now(), Date.now())
    .run();
  assert.equal((await usage(granted)).plan, "plus");
  await f.call("/api/admin/grants", "POST", { email: "granted@example.test" }, admin);
  assert.equal((await usage(granted)).plan, "unlimited");
  assert.equal((await f.call("/api/billing/checkout", "POST", {}, granted)).status, 404);
  await f.call("/api/admin/grants/granted%40example.test", "DELETE", undefined, admin);
  assert.equal((await usage(granted)).plan, "plus");
});
