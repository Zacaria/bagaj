import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { fixture } from "./helpers";
import { makeServer } from "../worker/mcp";

test("correction guidance respects clean-up settings and test-only saves do not use plan space", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("guidance@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  const server = makeServer(f.env, user.id),
    client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })).structuredContent as {
      next: string;
      cleanup: { due: boolean };
    };
  const content = (s: string) => `---\nname: alpha\ndescription: A task\n---\n${s}\n`;
  await call("save_skill", { name: "alpha", content: content("one") });
  const before = await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  await call("save_skill", {
    name: "alpha",
    content: content("one"),
    test: { situation: "case", expected: "right" },
  });
  const after = await (await f.call("/api/usage", "GET", undefined, cookie)).json();
  assert.deepEqual(after, before);
  const addition = await call("save_skill", { name: "alpha", content: content("one\nextra") });
  assert.doesNotMatch(addition.next, /replay them/);
  assert.match(addition.next, /skill_cleanup/);
  await call("skill_cleanup", { step: "offer" });
  const silent = await call("save_skill", { name: "alpha", content: content("one\nextra2") });
  assert.doesNotMatch(silent.next, /skill_cleanup/);
  await f.call("/api/settings", "PUT", { cleanupFrequency: "off" }, cookie);
  const off = await call("save_skill", { name: "alpha", content: content("one\nextra3") });
  assert.doesNotMatch(off.next, /skill_cleanup/);
  await f.call("/api/settings", "PUT", { cleanupFrequency: "monthly" }, cookie);
  await f.DB.prepare("UPDATE settings SET cleanupOfferedAt=? WHERE userId=?")
    .bind(Date.now() - 8 * 86400000, user.id)
    .run();
  let due: { next: string; cleanup: { due: boolean } } | undefined;
  for (let i = 0; i < 8; i++)
    due = await call("save_skill", { name: "alpha", content: content(`one\nnew ${i}`) });
  assert.ok(due);
  assert.equal(due.cleanup.due, true);
  assert.match(due.next, /settings ask for this reminder/);
});
