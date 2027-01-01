import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { fixture, origin } from "./helpers";
import { makeServer } from "../worker/mcp";
import { getCleanup, recordCleanup, saveSkill, updateSettings } from "../worker/skills";

type Result = {
  user: { id: string };
  message: string;
  cleanupFrequency: string;
  cleanup: { due: boolean; next: string };
  recorded: string;
  nextOfferAfter: string;
  guide: string;
};

const day = 86400000;
const content = (name: string, value: string) =>
  `---\nname: ${name}\ndescription: A task\n---\n${value}\n`;

test("clean-up timing, corrections, isolation and settings", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("cleanup@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as Result;
  const id = user.id;
  assert.deepEqual(await getCleanup(f.DB, id), { due: false });
  await recordCleanup(f.DB, id, "done");
  await recordCleanup(f.DB, id, "offer");
  const dates = await f.DB.prepare(
    "SELECT cleanupDoneAt,cleanupOfferedAt FROM settings WHERE userId=?",
  )
    .bind(id)
    .first();
  await updateSettings(f.DB, id, { cleanupFrequency: "weekly" });
  assert.deepEqual(
    await f.DB.prepare("SELECT cleanupDoneAt,cleanupOfferedAt FROM settings WHERE userId=?")
      .bind(id)
      .first(),
    dates,
  );
  await saveSkill(f.env, id, "alpha", content("alpha", "one"), "web");
  await f.DB.prepare("UPDATE settings SET cleanupDoneAt=?,cleanupOfferedAt=? WHERE userId=?")
    .bind(Date.now() - 8 * day, Date.now() - 8 * day, id)
    .run();
  assert.deepEqual(await getCleanup(f.DB, id), { due: true, corrections: 0, mostChanged: [] });
  await updateSettings(f.DB, id, { cleanupFrequency: "off" });
  assert.deepEqual(await getCleanup(f.DB, id), { due: false });
  await updateSettings(f.DB, id, { cleanupFrequency: "monthly" });
  assert.deepEqual(await getCleanup(f.DB, id), { due: false });
  for (let i = 0; i < 10; i++)
    await saveSkill(f.env, id, "alpha", content("alpha", String(i)), i % 2 ? "web" : "mcp");
  assert.deepEqual(await getCleanup(f.DB, id), {
    due: true,
    corrections: 10,
    mostChanged: [{ name: "alpha", corrections: 10 }],
  });
  await recordCleanup(f.DB, id, "offer");
  assert.deepEqual(await getCleanup(f.DB, id), { due: false });
  await recordCleanup(f.DB, id, "done");
  await f.DB.prepare("UPDATE settings SET cleanupOfferedAt=? WHERE userId=?")
    .bind(Date.now() - 8 * day, id)
    .run();
  assert.deepEqual(await getCleanup(f.DB, id), { due: false });
  const bad = await f.call("/api/settings", "PUT", { cleanupFrequency: "daily" }, cookie);
  assert.equal(bad.status, 400);
  assert.equal(((await bad.json()) as Result).message, "Invalid clean-up frequency.");
  assert.equal(
    (
      (await (
        await f.call("/api/settings", "PUT", { cleanupFrequency: "weekly" }, cookie)
      ).json()) as Result
    ).cleanupFrequency,
    "weekly",
  );
  assert.equal(
    ((await (await f.call("/api/settings", "GET", undefined, cookie)).json()) as Result)
      .cleanupFrequency,
    "weekly",
  );
});

test("corrections rank only retained skills after the last clean-up", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("rank@example.test");
  const otherCookie = await f.account("other@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as Result;
  const other = (await (await f.call("/api/me", "GET", undefined, otherCookie)).json()) as Result;
  for (const [name, count] of [
    ["alpha", 3],
    ["beta", 3],
    ["gamma", 2],
    ["delta", 1],
    ["deleted", 4],
  ] as const) {
    for (let i = 0; i <= count; i++)
      await saveSkill(f.env, user.id, name, content(name, String(i)), "web");
  }
  await saveSkill(f.env, other.user.id, "other", content("other", "1"), "mcp");
  await saveSkill(f.env, other.user.id, "other", content("other", "2"), "mcp");
  await f.DB.prepare("DELETE FROM skills WHERE userId=? AND name='deleted'").bind(user.id).run();
  await f.DB.prepare("UPDATE skills SET createdAt=? WHERE userId=?")
    .bind(Date.now() - 31 * day, user.id)
    .run();
  assert.deepEqual(await getCleanup(f.DB, user.id), {
    due: true,
    corrections: 9,
    mostChanged: [
      { name: "alpha", corrections: 3 },
      { name: "beta", corrections: 3 },
      { name: "gamma", corrections: 2 },
    ],
  });
  await recordCleanup(f.DB, user.id, "done");
  await f.DB.prepare("UPDATE settings SET cleanupDoneAt=? WHERE userId=?")
    .bind(Date.now() - 31 * day, user.id)
    .run();
  await f.DB.prepare(
    "UPDATE skill_versions SET createdAt=? WHERE skillId IN (SELECT id FROM skills WHERE userId=?)",
  )
    .bind(Date.now() - 32 * day, user.id)
    .run();
  assert.deepEqual(await getCleanup(f.DB, user.id), { due: true, corrections: 0, mostChanged: [] });
});

test("MCP offers and records clean-up without changing skills", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("mcp-cleanup@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as Result;
  await saveSkill(f.env, user.id, "alpha", content("alpha", "one"), "web");
  await f.DB.prepare("UPDATE skills SET createdAt=? WHERE userId=?")
    .bind(Date.now() - 31 * day, user.id)
    .run();
  const server = makeServer(f.env, user.id),
    client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = async (name: string, args = {}) =>
    (await client.callTool({ name, arguments: args })).structuredContent as Result;
  assert.equal((await call("get_settings")).cleanupFrequency, "monthly");
  const listed = await call("list_skills");
  assert.equal(listed.cleanup.due, true);
  assert.match(listed.cleanup.next, /Finish the user's task first/);
  const offer = await call("skill_cleanup", { step: "offer" });
  assert.equal(offer.recorded, "offer");
  assert.ok(Date.parse(offer.nextOfferAfter) > Date.now() + 6 * day);
  assert.match(offer.guide, new RegExp(origin + "/settings"));
  assert.equal((await call("list_skills")).cleanup.due, false);
  assert.deepEqual(await call("skill_cleanup", { step: "done" }), { recorded: "done" });
  const row = await f.DB.prepare("SELECT version FROM skills WHERE userId=?")
    .bind(user.id)
    .first<{ version: number }>();
  assert.ok(row);
  assert.equal(row.version, 1);
});
