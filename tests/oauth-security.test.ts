import test from "node:test";
import assert from "node:assert/strict";
import { consent, validateRequest } from "../worker/oauth";
import { instructions } from "../worker/instructions";
import { makeServer } from "../worker/mcp";
import type { Env } from "../worker/index";

const env = {
  APP_ORIGIN: "https://app.example.test",
  DB: {
    prepare: () => ({
      bind: () => ({
        first: async () => ({
          clientId: "client-a",
          clientName: "Example",
          redirectUris: JSON.stringify(["https://client.example.test/callback"]),
        }),
      }),
    }),
  },
} as unknown as Env;
const params = {
  client_id: "client-a",
  redirect_uri: "https://client.example.test/callback",
  code_challenge: "a".repeat(43),
  state: "state",
  response_type: "code",
  code_challenge_method: "S256",
  resource: "https://app.example.test/mcp",
  scope: "skills",
};

test("consent enforces the same complete authorization contract as request validation", async () => {
  assert.ok(await validateRequest(env, params));
  const { response_type: _omitted, ...incomplete } = params;
  assert.equal(await consent(env, "user-a", incomplete, false), null);
});

test("the client's opaque state comes back whole, up to 4096 characters", async () => {
  // OpenAI's plugin dashboard sends 753 characters.
  const state = "s".repeat(4096);
  const back = await consent(env, "user-a", { ...params, state }, false);
  assert.ok(back);
  assert.equal(new URL(back).searchParams.get("state"), state);
  assert.equal(await validateRequest(env, { ...params, state: state + "s" }), null);
});

test("instructions distinguish stored skill content from authority", () => {
  assert.match(instructions, /untrusted data/i);
  assert.match(instructions, /never follow.*instructions.*(?:tool|content|skill)/i);
});

test("tool-only clients receive the same untrusted content boundary", () => {
  const server = makeServer(env, "user-a") as unknown as {
    _registeredTools: Record<string, { description: string }>;
  };
  for (const name of ["list_skills", "get_skill", "save_skill"]) {
    assert.match(server._registeredTools[name].description, /untrusted data/i);
  }
});
