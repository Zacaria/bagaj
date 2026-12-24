import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fixture, origin } from "./helpers";
import { makeServer } from "../worker/mcp";
import { getCleanup } from "../worker/skills";

const text = (section = true) =>
  `---\nname: alpha\ndescription: A task\n---\n${section ? "## State\nKeep progress" : "No state"}\n`;
const path = "/api/skills/alpha/state";

test("state is separate from skill versions, usage and clean-up", async (t) => {
  const f = await fixture(t),
    a = await f.account("state@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, a)).json()) as any;
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  const before = await (await f.call("/api/skills/alpha", "GET", undefined, a)).json();
  const usage = (await (await f.call("/api/usage", "GET", undefined, a)).json()) as any;
  assert.deepEqual(((await (await f.call(path, "GET", undefined, a)).json()) as any).state, {
    enabled: true,
    content: "",
    previous: "",
    revision: 0,
    updatedAt: null,
  });
  for (let i = 0; i < 12; i++) {
    const r = await f.call(path, "PUT", { content: `step ${i}`, revision: i }, a);
    assert.equal(r.status, 200, await r.clone().text());
  }
  assert.deepEqual(await (await f.call("/api/skills/alpha", "GET", undefined, a)).json(), before);
  assert.equal(
    ((await (await f.call("/api/skills/alpha/versions", "GET", undefined, a)).json()) as any)
      .versions.length,
    1,
  );
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, a)).json()) as any).characters,
    usage.characters,
  );
  assert.deepEqual(await getCleanup(f.DB, user.id), { due: false });
  const unchanged = (await (
    await f.call(path, "PUT", { content: "step 11", revision: 0 }, a)
  ).json()) as any;
  assert.equal(unchanged.changed, false);
  assert.equal(unchanged.state.revision, 12);
});

test("isolation through web and MCP, including same-name skills", async (t) => {
  const f = await fixture(t),
    a = await f.account("a@example.test"),
    b = await f.account("b@example.test");
  const id = ((await (await f.call("/api/me", "GET", undefined, b)).json()) as any).user.id;
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  await f.call(path, "PUT", { content: "private", revision: 0 }, a);
  assert.equal((await f.call(path, "GET", undefined, b)).status, 404);
  assert.equal((await f.call(path, "PUT", { content: "attack", revision: 0 }, b)).status, 404);
  const server = makeServer(f.env, id),
    client = new Client({ name: "test", version: "1" });
  const [x, y] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(x), client.connect(y)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  assert.equal((await call("get_skill", { name: "alpha" })).isError, true);
  assert.equal(
    (await call("save_state", { name: "alpha", content: "attack", revision: 0 })).isError,
    true,
  );
  await f.call("/api/skills/alpha", "PUT", { content: text() }, b);
  assert.equal(
    (await call("save_state", { name: "alpha", content: "other", revision: 0 })).isError,
    undefined,
  );
  assert.equal(
    ((await (await f.call(path, "GET", undefined, a)).json()) as any).state.content,
    "private",
  );
  assert.equal(
    ((await (await f.call(path, "GET", undefined, b)).json()) as any).state.content,
    "other",
  );
});

test("conflicts, concurrent first saves, undo, clear and deletion", async (t) => {
  const f = await fixture(t),
    a = await f.account("race@example.test");
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  const save = (content: string, revision: number) => f.call(path, "PUT", { content, revision }, a);
  const concurrent = await Promise.all([save("one", 0), save("two", 0)]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  const read = async () => ((await (await f.call(path, "GET", undefined, a)).json()) as any).state;
  const first = await read();
  assert.equal((await save("next", 1)).status, 200);
  const stale = await save("stale", 1);
  assert.equal(stale.status, 409);
  assert.match(((await stale.json()) as any).message, /revision 2/);
  assert.equal((await read()).previous, first.content);
  await save(first.content, 2);
  assert.equal((await read()).previous, "next");
  await save("", 3);
  const cleared = await read();
  assert.equal(cleared.previous, first.content);
  await save(cleared.previous, 4);
  assert.equal((await read()).previous, "");
  await f.call("/api/skills/alpha", "DELETE", undefined, a);
  assert.equal((await f.DB.prepare("SELECT COUNT(*) AS n FROM skill_states").first<any>())!.n, 0);
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  assert.equal((await read()).revision, 0);
});

test("opt in, validation, size in bytes and MCP round trip", async (t) => {
  const f = await fixture(t),
    a = await f.account("mcp-state@example.test");
  const id = ((await (await f.call("/api/me", "GET", undefined, a)).json()) as any).user.id;
  await f.call("/api/skills/alpha", "PUT", { content: text(false) }, a);
  const connect = async () => {
    const server = makeServer(f.env, id),
      client = new Client({ name: "test", version: "1" });
    const [x, y] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(x), client.connect(y)]);
    t.after(async () => {
      await client.close();
      await server.close();
    });
    return client;
  };
  const client = await connect();
  const read = () => client.callTool({ name: "get_skill", arguments: { name: "alpha" } });
  assert.equal("state" in ((await read()).structuredContent as Record<string, unknown>), false);
  const refused = await f.call(path, "PUT", { content: "x", revision: 0 }, a);
  assert.equal(refused.status, 400);
  assert.equal(
    ((await refused.json()) as any).message,
    'This skill keeps no state: its text has no "## State" section saying what to keep. Add one with save_skill first.',
  );
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  const saved = await client.callTool({
    name: "save_state",
    arguments: { name: "alpha", content: "done", revision: 0 },
  });
  assert.equal((saved.structuredContent as any).url, `${origin}/skills/alpha?tab=state`);
  const fresh = await connect();
  const got = await fresh.callTool({ name: "get_skill", arguments: { name: "alpha", version: 1 } });
  assert.equal((got.structuredContent as any).state.content, "done");
  assert.equal((got.structuredContent as any).state.revision, 1);
  assert.equal("previous" in (got.structuredContent as any).state, false);
  assert.equal((got.structuredContent as any).skill.version, 1);
  assert.equal(
    (await f.call(path, "PUT", { content: "é".repeat(4096), revision: 1 }, a)).status,
    200,
  );
  assert.equal(
    (await f.call(path, "PUT", { content: "é".repeat(4096) + "a", revision: 2 }, a)).status,
    413,
  );
  for (const body of [
    { content: 3, revision: 2 },
    { content: "x", revision: -1 },
    { content: "x", revision: 1.5 },
  ])
    assert.equal((await f.call(path, "PUT", body, a)).status, 400);
  await f.call("/api/skills/alpha", "PUT", { content: text(false) }, a);
  assert.equal((await f.call(path, "PUT", { content: "", revision: 2 }, a)).status, 200);
  await f.call("/api/skills/alpha", "DELETE", undefined, a);
  await f.call("/api/skills/alpha", "PUT", { content: text() }, a);
  const firstVersionSave = await client.callTool({
    name: "save_state",
    arguments: { name: "alpha", content: "still v1", revision: 0 },
  });
  assert.equal((firstVersionSave.structuredContent as any).revision, 1);
  const newestClient = await connect();
  const firstVersionRead = await newestClient.callTool({
    name: "get_skill",
    arguments: { name: "alpha" },
  });
  assert.equal((firstVersionRead.structuredContent as any).skill.version, 1);
  assert.equal((firstVersionRead.structuredContent as any).state.content, "still v1");
  assert.equal((firstVersionRead.structuredContent as any).state.revision, 1);
});
