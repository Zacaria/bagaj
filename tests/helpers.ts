import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import worker from "../worker/index";

export const origin = "http://localhost:8787";
export async function fixture(t: TestContext, extraEnv: Record<string, string> = {}) {
  let DB: D1Database;
  if (process.env.TEST_DB === "sqlite") {
    const { DatabaseSync } = await import("node:sqlite");
    const { d1 } = await import("../server/d1");
    const { migrate } = await import("../server/database");
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    migrate(db);
    DB = d1(db);
  } else {
    const { Miniflare } = await import("miniflare");
    const mf = new Miniflare({
      modules: true,
      script: "export default {fetch(){return new Response('local')}}",
      d1Databases: ["DB"],
      compatibilityDate: "2026-07-01",
    });
    t.after(() => mf.dispose());
    DB = (await mf.getD1Database("DB")) as unknown as D1Database;
    const dir = new URL("../worker/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      for (const stmt of (await readFile(new URL(file, dir), "utf8"))
        .split("-- statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean))
        await DB.prepare(stmt).run();
    }
  }
  const env = {
    DB,
    REGISTRATION_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_ATTEMPT_LIMITER: { limit: async () => ({ success: true }) },
    ...extraEnv,
    APP_ORIGIN: origin,
    AUTH_SECRET: "synthetic-test-secret-with-at-least-32-characters",
    ASSETS: { fetch: async () => new Response("assets") },
  } as unknown as import("../worker/index").Env;
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    cookie?: string,
    extra: Record<string, string> = {},
  ) {
    return worker.fetch(
      new Request(origin + path, {
        method,
        headers: {
          origin,
          "CF-Connecting-IP": "192.0.2.1",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(cookie ? { cookie } : {}),
          ...extra,
        },
        ...(body === undefined
          ? {}
          : { body: body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body) }),
      }),
      env,
    );
  }
  async function account(email: string) {
    const r = await call("/api/auth/sign-up/email", "POST", {
      email,
      password: "Synthetic-password-123",
      name: email,
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
  }
  /** Sends the files of a folder, then gives what an import says about them. */
  async function upload(cookie: string, files: Record<string, Uint8Array | string>) {
    const list = [];
    for (const [path, body] of Object.entries(files)) {
      const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
      const r = await call("/api/files", "PUT", bytes, cookie);
      assert.equal(r.status, 200, await r.clone().text());
      list.push({ path, digest: ((await r.json()) as { digest: string }).digest });
    }
    return list;
  }
  return { DB, env, call, account, upload };
}

export async function token(
  f: Awaited<ReturnType<typeof fixture>>,
  cookie: string,
  clientName = "Test",
) {
  const redirect_uri = "https://client.example/callback",
    verifier = "x".repeat(43);
  const client: { client_id: string } = await (
    await f.call("/oauth/register", "POST", {
      client_name: clientName,
      redirect_uris: [redirect_uri],
    })
  ).json();
  const p = {
    client_id: client.client_id,
    redirect_uri,
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "test",
    resource: origin + "/mcp",
  };
  const { user }: { user: { id: string } } = await (
    await f.call("/api/me", "GET", undefined, cookie)
  ).json();
  const approval = await f.call(
    "/api/oauth/approve",
    "POST",
    { ...p, expectedUserId: user.id },
    cookie,
  );
  assert.equal(approval.status, 200, await approval.clone().text());
  const { redirect }: { redirect: string } = await approval.json();
  const response = await f.call("/oauth/token", "POST", {
    grant_type: "authorization_code",
    client_id: client.client_id,
    redirect_uri,
    code: new URL(redirect).searchParams.get("code"),
    code_verifier: verifier,
  });
  assert.equal(response.status, 200, await response.clone().text());
  return {
    clientId: client.client_id,
    ...((await response.json()) as { access_token: string; refresh_token: string }),
  };
}

export function rpc(
  f: Awaited<ReturnType<typeof fixture>>,
  access: string,
  method: string,
  params: Record<string, unknown> = {},
) {
  const name =
    typeof params.name === "string"
      ? params.name
      : typeof params.uri === "string"
        ? params.uri
        : "";
  return f.call(
    "/mcp",
    "POST",
    {
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: "2026-07-28",
          [CLIENT_INFO_META_KEY]: { name: "test", version: "1" },
          [CLIENT_CAPABILITIES_META_KEY]: {},
        },
      },
    },
    undefined,
    {
      authorization: `Bearer ${access}`,
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
    },
  );
}

export async function googleSignIn(
  _t: TestContext,
  f: Awaited<ReturnType<typeof fixture>>,
  email: string,
  verified = true,
  errorCallbackURL?: string,
) {
  Object.assign(f.env, {
    GOOGLE_CLIENT_ID: "synthetic-client",
    GOOGLE_CLIENT_SECRET: "synthetic-secret",
  });
  const start = await f.call("/api/auth/sign-in/social", "POST", {
    provider: "google",
    callbackURL: "/skills",
    ...(errorCallbackURL ? { errorCallbackURL } : {}),
  });
  assert.equal(start.status, 200, await start.clone().text());
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  assert.ok(state);
  const cookie = start.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", kid: "synthetic", typ: "JWT" })}.${encode({ iss: "https://accounts.google.com", aud: "synthetic-client", sub: "google-subject", email, email_verified: verified, name: "A", iat: now, exp: now + 3600 })}`;
  const sign = createSign("RSA-SHA256");
  sign.update(unsigned);
  const token = `${unsigned}.${sign.sign(privateKey).toString("base64url")}`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({
        access_token: "synthetic-access",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: token,
      });
    if (url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({
        keys: [
          { ...publicKey.export({ format: "jwk" }), kid: "synthetic", alg: "RS256", use: "sig" },
        ],
      });
    return originalFetch(input, init);
  };
  try {
    return await f.call(
      `/api/auth/callback/google?code=synthetic-code&state=${encodeURIComponent(state)}`,
      "GET",
      undefined,
      cookie,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}
