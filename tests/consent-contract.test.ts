import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import * as web from "../web/src/lib/api";
import { fixture, origin } from "./helpers";

test("authorization grant persists token and consumes code in one D1 batch", async (t) => {
  const f = await fixture(t);
  const cookie = await f.account("grant@example.com");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  const reg = (await (
    await f.call("/oauth/register", "POST", {
      client_name: "Fixture",
      redirect_uris: ["https://client.example/cb"],
    })
  ).json()) as { client_id: string };
  const verifier = "v".repeat(43);
  const p = {
    client_id: reg.client_id,
    redirect_uri: "https://client.example/cb",
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "state",
    resource: origin + "/mcp",
  };
  const result = (await (
    await f.call("/api/oauth/approve", "POST", { ...p, expectedUserId: user.id }, cookie)
  ).json()) as {
    redirect: string;
  };
  const code = new URL(result.redirect).searchParams.get("code");
  const original = f.env.DB;
  const statements: string[] = [];
  const batches: string[][] = [];
  f.env.DB = new Proxy(original, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => {
          statements.push(sql);
          return target.prepare(sql);
        };
      if (prop === "batch")
        return async (stmts: D1PreparedStatement[]) => {
          assert.equal(stmts.length, 2);
          batches.push(statements.slice(-2));
          return target.batch(stmts);
        };
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const response = await f.call("/oauth/token", "POST", {
    grant_type: "authorization_code",
    client_id: reg.client_id,
    redirect_uri: p.redirect_uri,
    code,
    code_verifier: verifier,
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.match(batches[0][0], /INSERT INTO oauth_tokens.*SELECT.*FROM oauth_codes/);
  assert.match(batches[0][1], /UPDATE oauth_codes SET consumedAt/);
  const row = await original
    .prepare("SELECT consumedAt FROM oauth_codes")
    .first<{ consumedAt: number | null }>();
  assert.ok(row?.consumedAt);
  assert.equal((await original.prepare("SELECT * FROM oauth_tokens").all()).results.length, 1);
});

test("inspected UI parameters are accepted by both decision endpoints", async (t) => {
  const f = await fixture(t);
  const cookie = await f.account("ui@example.com");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  const reg = (await (
    await f.call("/oauth/register", "POST", {
      client_name: "Fixture",
      redirect_uris: ["https://client.example/cb"],
    })
  ).json()) as { client_id: string };
  const p = {
    client_id: reg.client_id,
    redirect_uri: "https://client.example/cb",
    response_type: "code",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    state: "state",
    resource: origin + "/mcp",
    scope: "skills",
  };
  const search = "?" + new URLSearchParams(p);
  assert.equal((await f.call("/api/oauth/request" + search, "GET", undefined, cookie)).status, 200);
  const payload = web.oauthDecisionBody(search, user.id);
  assert.deepEqual(payload, { ...p, expectedUserId: user.id });
  for (const decision of ["deny", "approve"]) {
    const response = await f.call("/api/oauth/" + decision, "POST", payload, cookie);
    assert.equal(response.status, 200, await response.clone().text());
  }
  const withoutScope = new URLSearchParams(search);
  withoutScope.delete("scope");
  const noScope = web.oauthDecisionBody("?" + withoutScope, user.id);
  assert.equal("scope" in noScope, false);
  assert.equal((await f.call("/api/oauth/approve", "POST", noScope, cookie)).status, 200);
});

test("disconnect atomically removes the selected owner's codes and tokens only", async (t) => {
  const f = await fixture(t);
  const cookie = await f.account("owner@example.com");
  await f.account("other@example.com");
  const owner = await f.DB.prepare("SELECT id FROM user WHERE email=?")
    .bind("owner@example.com")
    .first<{ id: string }>();
  const other = await f.DB.prepare("SELECT id FROM user WHERE email=?")
    .bind("other@example.com")
    .first<{ id: string }>();
  assert.ok(owner);
  assert.ok(other);
  for (const c of ["a", "b"])
    await f.DB.prepare("INSERT INTO oauth_clients VALUES(?,?,?,?)").bind(c, c, "[]", 1).run();
  for (const [user, client] of [
    [owner.id, "a"],
    [owner.id, "b"],
    [other.id, "a"],
  ]) {
    const key = user + client;
    await f.DB.prepare(
      "INSERT INTO oauth_codes(codeHash,userId,clientId,redirectUri,codeChallenge,resource,expiresAt) VALUES(?,?,?,?,?,?,?)",
    )
      .bind(key, user, client, "x", "x", "x", 9999999999999)
      .run();
    await f.DB.prepare(
      "INSERT INTO oauth_tokens(id,userId,clientId,resource,accessTokenHash,refreshTokenHash,accessExpiresAt,refreshExpiresAt,createdAt) VALUES(?,?,?,?,?,?,?,?,?)",
    )
      .bind(key, user, client, "x", key + "a", key + "r", 1, 1, 1)
      .run();
  }
  assert.equal((await f.call("/api/connections/a", "DELETE", undefined, cookie)).status, 200);
  for (const table of ["oauth_codes", "oauth_tokens"]) {
    const rows = await f.DB.prepare(
      `SELECT userId,clientId FROM ${table} ORDER BY userId,clientId`,
    ).all();
    assert.equal(rows.results.length, 2);
    assert.ok(!rows.results.some((r) => r.userId === owner.id && r.clientId === "a"));
  }
});
