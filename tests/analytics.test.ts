import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { aiTool } from "../worker/analytics";
import { fixture, origin } from "./helpers";

test("product events: sign-up, AI tool connected, MCP calls and skill saves, pseudonymous only", async (t) => {
  type Point = { indexes: string[]; blobs: string[]; doubles: number[] };
  const points: Point[] = [];
  const events = { writeDataPoint: (p: Point) => points.push(p) };
  const f = await fixture(t, { EVENTS: events } as never);
  const email = "carol@example.test";
  const cookie = await f.account(email);
  const user = (await f.DB.prepare("SELECT id FROM user WHERE email=?").bind(email).first()) as {
    id: string;
  };

  const redirect_uri = "https://client.example/callback",
    verifier = "y".repeat(43),
    challenge = createHash("sha256").update(verifier).digest("base64url");
  const client: { client_id: string } = await (
    await f.call("/oauth/register", "POST", {
      client_name: "Claude Code",
      redirect_uris: [redirect_uri],
    })
  ).json();
  const p = {
    client_id: client.client_id,
    redirect_uri,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "s",
    resource: origin + "/mcp",
  };
  const approved: { redirect: string } = await (
    await f.call("/api/oauth/approve", "POST", { ...p, expectedUserId: user.id }, cookie)
  ).json();
  const tokens: { access_token: string } = await (
    await f.call("/oauth/token", "POST", {
      grant_type: "authorization_code",
      client_id: client.client_id,
      redirect_uri,
      code: new URL(approved.redirect).searchParams.get("code"),
      code_verifier: verifier,
    })
  ).json();
  const call = async (name: string, args: unknown) =>
    (
      await f.call(
        "/mcp",
        "POST",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
        undefined,
        {
          authorization: "Bearer " + tokens.access_token,
          accept: "application/json, text/event-stream",
        },
      )
    ).json();
  const secret = "SECRET-SKILL-TEXT";
  const content = (s: string) => `---\nname: my-voice\ndescription: Voice\n---\n${secret} ${s}\n`;
  await call("save_skill", { name: "my-voice", content: content("one") });
  await call("save_skill", { name: "my-voice", content: content("two") });
  await call("get_skill", { name: "missing" });
  const web = await f.call("/api/skills/my-voice", "PUT", { content: content("three") }, cookie);
  assert.equal(web.status, 200);

  assert.deepEqual(
    points.map((x) => x.blobs),
    [
      ["signup", "email", "", "ok"],
      ["connect", "", "claude", "ok"],
      ["skill_created", "mcp", "claude", "ok"],
      ["mcp_call", "save_skill", "claude", "ok"],
      ["skill_updated", "mcp", "claude", "ok"],
      ["mcp_call", "save_skill", "claude", "ok"],
      ["mcp_call", "get_skill", "claude", "error"],
      ["skill_updated", "web", "", "ok"],
    ],
  );
  const keys = new Set(points.map((x) => x.indexes[0]));
  assert.equal(keys.size, 1, "one stable key per user");
  const [key] = keys;
  assert.match(key, /^[0-9a-f]{24}$/);
  const raw = JSON.stringify(points);
  for (const leak of [user.id, email, secret, "carol"]) assert.ok(!raw.includes(leak), leak);

  // Reads and writes both count toward the account's day; web saves do not.
  const days = (await f.DB.prepare("SELECT * FROM mcp_usage_days").all()).results;
  assert.deepEqual(days, [{ userKey: key, day: new Date().toISOString().slice(0, 10), calls: 3 }]);
});

test("AI tool families from OAuth client names", () => {
  assert.deepEqual(
    [
      "Claude Code",
      "claude.ai",
      "ChatGPT",
      "Codex",
      "GitHub Copilot",
      "Visual Studio Code",
      "Gemini CLI",
      "MCP client",
    ].map(aiTool),
    ["claude", "claude", "chatgpt", "codex", "copilot", "copilot", "gemini", "other"],
  );
});

test("Analytics Engine binding is optional", async (t) => {
  const f = await fixture(t);
  await f.account("dave@example.test");
});
