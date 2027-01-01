import test from "node:test";
import assert from "node:assert/strict";
import { fixture, googleSignIn } from "./helpers";
import { passwordSql } from "../scripts/password-sql";
import { planFor } from "../worker/plans";
import { homeRedirect } from "../web/src/lib/home";
import { installTools, setupPrompt } from "../web/src/landing/install";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

test("self-hosted sign-ups close after the first account", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  assert.deepEqual(await (await f.call("/api/auth-providers")).json(), { google: false });
  await f.account("first@example.test");
  assert.deepEqual(await (await f.call("/api/auth-providers")).json(), {
    google: false,
    signups: false,
  });
  const second = await f.call("/api/auth/sign-up/email", "POST", {
    email: "second@example.test",
    password: "Synthetic-password-123",
    name: "Second",
  });
  assert.equal(second.status, 403);
  assert.equal(((await second.json()) as { code: string }).code, "signups_closed");
  assert.equal((await f.DB.prepare("SELECT id FROM user").all()).results.length, 1);
  assert.equal(
    (
      await f.call("/api/auth/sign-in/email", "POST", {
        email: "first@example.test",
        password: "Synthetic-password-123",
      })
    ).status,
    200,
  );
});

test("Google respects closed self-hosted sign-ups but links the owner", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  await f.account("owner@example.test");
  const refused = await googleSignIn(t, f, "other@example.test", true, "/?from=test");
  assert.equal(refused.status, 302);
  const location = refused.headers.get("location");
  assert.ok(location);
  assert.match(location, /error=signups_closed/);
  assert.equal((await f.DB.prepare("SELECT id FROM user").all()).results.length, 1);
  const refusedCookie = refused.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  assert.equal((await f.call("/api/me", "GET", undefined, refusedCookie)).status, 401);
  const linked = await googleSignIn(t, f, "owner@example.test");
  assert.equal(linked.headers.get("location"), "/skills");
  const cookie = linked.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  assert.equal((await f.call("/api/me", "GET", undefined, cookie)).status, 200);
  assert.equal((await f.DB.prepare("SELECT id FROM user").all()).results.length, 1);
});

test("Google can create the first self-hosted account", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  const response = await googleSignIn(t, f, "owner@example.test");
  assert.equal(response.headers.get("location"), "/skills");
  assert.equal((await f.DB.prepare("SELECT id FROM user").all()).results.length, 1);
});

test("self-hosted opt-in and hosted mode permit further registrations", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true", SIGNUPS_OPEN: "true" });
  await f.account("first@example.test");
  await f.account("second@example.test");
  assert.equal((await googleSignIn(t, f, "third@example.test")).headers.get("location"), "/skills");
  assert.equal((await f.DB.prepare("SELECT id FROM user").all()).results.length, 3);
  const hosted = await fixture(t, { SIGNUPS_OPEN: "false" });
  await hosted.account("first@example.test");
  await hosted.account("second@example.test");
  assert.deepEqual(await (await hosted.call("/api/auth-providers")).json(), { google: false });
});

test("password SQL changes credentials, invalidates sessions and handles quoted addresses", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  const email = "o'neil@example.test";
  const cookie = await f.account(email);
  const owner = await f.DB.prepare("SELECT id FROM user WHERE email=?")
    .bind(email)
    .first<{ id: string }>();
  assert.ok(owner);
  await f.DB.prepare("INSERT INTO oauth_clients VALUES(?,?,?,?)")
    .bind("fixture", "Fixture", "[]", 1)
    .run();
  await f.DB.prepare(
    "INSERT INTO oauth_tokens(id,userId,clientId,resource,accessTokenHash,refreshTokenHash,accessExpiresAt,refreshExpiresAt,createdAt) VALUES(?,?,?,?,?,?,?,?,?)",
  )
    .bind("token", owner.id, "fixture", "x", "access", "refresh", 1, 1, 1)
    .run();
  const sql = await passwordSql(email.toUpperCase(), "New-password-123");
  const [insert, remove] = sql.split("\n");
  assert.equal((await f.DB.prepare(insert).all()).results.length, 1);
  await f.DB.prepare(remove).run();
  assert.equal((await f.DB.prepare("SELECT id FROM oauth_tokens").all()).results.length, 1);
  assert.equal((await f.call("/api/me", "GET", undefined, cookie)).status, 401);
  assert.equal(
    (await f.call("/api/auth/sign-in/email", "POST", { email, password: "Synthetic-password-123" }))
      .status,
    401,
  );
  assert.equal(
    (await f.call("/api/auth/sign-in/email", "POST", { email, password: "New-password-123" }))
      .status,
    200,
  );
  const unknown = (await passwordSql("nobody@example.test", "New-password-123")).split("\n");
  assert.equal((await f.DB.prepare(unknown[0]).all()).results.length, 0);
  await f.DB.prepare(unknown[1]).run();
  assert.equal((await f.DB.prepare("SELECT id FROM account").all()).results.length, 1);
  await assert.rejects(passwordSql(email, "1234567"), /8 to 128/);
});

test("password SQL adds credentials to a Google-only owner", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  await googleSignIn(t, f, "owner@example.test");
  const [insert, remove] = (await passwordSql("owner@example.test", "New-password-123")).split(
    "\n",
  );
  assert.equal((await f.DB.prepare(insert).all()).results.length, 1);
  await f.DB.prepare(remove).run();
  assert.equal(
    (
      await f.call("/api/auth/sign-in/email", "POST", {
        email: "owner@example.test",
        password: "New-password-123",
      })
    ).status,
    200,
  );
});

test("self-hosted accounts can save 26 skills", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" });
  const cookie = await f.account("self-hosted@example.test");
  for (let i = 1; i <= 26; i++) {
    const name = `s${i}`;
    const response = await f.call(
      `/api/skills/${name}`,
      "PUT",
      { content: `---\nname: ${name}\ndescription: Test\n---\nx` },
      cookie,
    );
    assert.equal(response.status, 200, await response.clone().text());
  }
  const usage: { plan: string; limits: unknown; skills: number; billing: { enabled: boolean } } =
    await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  assert.equal(usage.plan, "unlimited");
  assert.deepEqual(usage.limits, { skills: null, characters: null, files: null });
  assert.equal(usage.skills, 26);
  assert.equal(await planFor({ DB: f.DB, SELF_HOSTED: "false" }, "missing"), "free");
});

test("self-hosted mode disables billing even when Stripe is configured", async (t) => {
  const f = await fixture(t, {
    SELF_HOSTED: "true",
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "whsec_fake",
  });
  const cookie = await f.account("billing-self-hosted@example.test");
  assert.deepEqual(await (await f.call("/api/plus")).json(), { available: false });
  const usage: { plan: string; limits: unknown; skills: number; billing: { enabled: boolean } } =
    await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  assert.equal(usage.billing.enabled, false);
  const checkout = await f.call("/api/billing/checkout", "POST", {}, cookie);
  assert.equal(checkout.status, 404);
  assert.equal(((await checkout.json()) as { error: string }).error, "plus_unavailable");
  assert.equal((await f.call("/api/stripe/webhook", "POST", {})).status, 404);
});

test("install instructions use the instance origin", () => {
  const origin = "https://skills.example.com";
  const instructions = JSON.stringify(installTools(origin)) + setupPrompt(origin);
  assert.match(instructions, /https:\/\/skills\.example\.com\/mcp/);
  assert.doesNotMatch(instructions, /bagaj\.io/);
  assert.match(instructions, /edit your skills on skills\.example\.com/);
});

test("self-hosted home redirects signed-in visitors", () => {
  assert.equal(homeRedirect(true, "", true), "/skills");
  assert.equal(homeRedirect(true, "?next=/connect", true), "/connect");
  assert.equal(homeRedirect(true, "?next=//evil.example", true), "/skills");
  assert.equal(homeRedirect(false, "", true), null);
});

test("self-hosted and hosted builds contain only their respective integrations", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "bagaj-build-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const collect = async (path: string): Promise<string> => {
    let text = "";
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const file = join(path, entry.name);
      if (entry.isDirectory()) text += await collect(file);
      else if (/\.(html|js|css)$/.test(entry.name)) text += await readFile(file, "utf8");
    }
    return text;
  };
  for (const mode of ["self-host", "production"]) {
    const outDir = join(dir, mode);
    await build({ mode, logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const text = await collect(outDir);
    if (mode === "self-host") {
      for (const value of ["havesomecode.io", "cloudflareinsights", "bagaj.io/mcp"])
        assert.ok(!text.includes(value), value);
      assert.ok(text.includes("github.com/Zacaria/bagaj"));
      const entries = await readdir(outDir);
      assert.ok(!entries.includes("privacy") && !entries.includes("terms"));
    } else {
      for (const value of [
        "frictions.havesomecode.io",
        "cloudflareinsights",
        "havesome-feedback.havesomecode.io",
        "https://bagaj.io/og.png",
      ])
        assert.ok(text.includes(value), value);
      assert.ok((await readFile(join(outDir, "privacy/index.html"), "utf8")).includes("Privacy"));
    }
  }
});
