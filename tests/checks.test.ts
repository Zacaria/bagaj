import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { fixture, origin } from "./helpers";
import { makeServer } from "../worker/mcp";
import { standing } from "../worker/checks";

const text = (body = "first") => `---\nname: alpha\ndescription: A task\n---\n${body}\n`;

test("standing counts a strict majority", () => {
  for (const [results, status] of [
    [[], "not_checked"],
    [["helps"], "helps"],
    [["helps", "worse"], "no_difference"],
    [["helps", "helps", "worse"], "helps"],
    [["helps", "worse", "no_difference"], "no_difference"],
    [["worse"], "worse"],
  ] as const)
    assert.equal(standing(1, [...results]).status, status);
  assert.deepEqual(standing(7, ["helps", "no_difference", "worse"]), {
    version: 7,
    status: "no_difference",
    checks: 3,
    helps: 1,
    noDifference: 1,
    worse: 1,
  });
  assert.equal(standing(1, ["helps", "no_difference"]).status, "no_difference");
  assert.equal(standing(1, ["helps", "helps", "no_difference"]).status, "helps");
});

test("blind checks across MCP and web", async (t) => {
  const f = await fixture(t),
    a = await f.account("check-a@example.test"),
    b = await f.account("check-b@example.test");
  const user = async (cookie: string) =>
    ((await (await f.call("/api/me", "GET", undefined, cookie)).json()) as { user: { id: string } })
      .user.id;
  const connect = async (id: string) => {
    const server = makeServer(f.env, id, "claude"),
      client = new Client({ name: "test", version: "1" });
    const [x, y] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(x), client.connect(y)]);
    t.after(async () => {
      await client.close();
      await server.close();
    });
    return (args: Record<string, unknown>) =>
      client.callTool({ name: "skill_check", arguments: { name: "alpha", ...args } });
  };
  const call = await connect(await user(a)),
    other = await connect(await user(b));
  const api = "/api/skills/alpha/checks";
  assert.equal((await f.call(api)).status, 401);
  assert.equal((await f.call(api, "GET", undefined, a)).status, 404);
  assert.equal((await call({ step: "start", alreadyRead: true })).isError, true);
  assert.equal((await f.call("/api/skills/alpha", "PUT", { content: text() }, a)).status, 200);
  assert.equal((await call({ step: "start" })).isError, true);
  assert.match(JSON.stringify((await call({ step: "start" })).content), /alreadyRead/);
  assert.match(JSON.stringify((await call({ step: "read" })).content), /check/);
  assert.match(JSON.stringify((await call({ step: "verdict", check: "x" })).content), /choice/);
  assert.equal((await call({ step: "start", alreadyRead: false, text: "private" })).isError, true);
  assert.equal(
    ((await call({ step: "start", alreadyRead: true })).structuredContent as { started: boolean })
      .started,
    false,
  );
  const count = await f.DB.prepare("SELECT COUNT(*) n FROM skill_checks").first<{ n: number }>();
  assert.ok(count);
  assert.equal(count.n, 0);
  assert.equal((await f.call(api, "GET", undefined, b)).status, 404);
  assert.equal((await other({ step: "start", alreadyRead: false })).isError, true);
  await f.call("/api/skills/alpha", "PUT", { content: text("other") }, b);
  const start = async () =>
    (await call({ step: "start", alreadyRead: false })).structuredContent as {
      started: boolean;
      check: string;
    };
  const first = await start();
  assert.equal(first.started, true);
  assert.equal("order" in first, false);
  const resultWithout = "PRIVATE-RESULT";
  assert.match(
    JSON.stringify((await call({ step: "read", check: first.check, resultWithout: " " })).content),
    /do the task without the skill first/,
  );
  assert.equal((await other({ step: "read", check: first.check, resultWithout })).isError, true);
  assert.equal((await call({ step: "verdict", check: first.check, choice: "A" })).isError, true);
  const replacement = await start();
  assert.match(
    JSON.stringify((await call({ step: "read", check: first.check, resultWithout })).content),
    /replaced by a newer one/,
  );
  const read = async (check: string) =>
    (await call({ step: "read", check, resultWithout })).structuredContent as {
      order: { A: string; B: string };
      skill: { version: number };
      state: unknown;
      next: string;
    };
  const r = await read(replacement.check);
  assert.deepEqual((await read(replacement.check)).order, r.order);
  assert.equal(r.skill.version, 1);
  await f.call("/api/skills/alpha", "PUT", { content: text("second") }, a);
  assert.equal((await read(replacement.check)).skill.version, 1);
  const letter = r.order.A === "with the skill" ? "A" : "B";
  const verdict = (await call({ step: "verdict", check: replacement.check, choice: letter }))
    .structuredContent as { recorded: string; standing: { version: number }; url: string };
  assert.equal(verdict.recorded, "helps");
  assert.equal(verdict.standing.version, 1);
  assert.equal(verdict.url, `${origin}/skills/alpha?tab=checks`);
  assert.equal(
    (await call({ step: "verdict", check: replacement.check, choice: letter })).isError,
    true,
  );
  const current = (await (await f.call(api, "GET", undefined, a)).json()) as {
    current: { status: string };
    checks: { version: number }[];
  };
  assert.equal(current.current.status, "not_checked");
  assert.equal(current.checks[0].version, 1);
  for (const [forced, choice, expected] of [
    [1, "A", "helps"],
    [0, "B", "helps"],
    [1, "B", "worse"],
    [0, "no_difference", "no_difference"],
  ] as const) {
    const s = await start();
    await f.DB.prepare("UPDATE skill_checks SET version=2,skillIsA=? WHERE id=?")
      .bind(forced, s.check)
      .run();
    const got = await read(s.check);
    assert.equal(got.order[forced ? "A" : "B"], "with the skill");
    const v = (await call({ step: "verdict", check: s.check, choice })).structuredContent as {
      recorded: string;
      standing: { version: number };
      url: string;
    };
    assert.equal(v.recorded, expected);
  }
  assert.equal(
    ((await (await f.call(api, "GET", undefined, b)).json()) as { checks: unknown[] }).checks
      .length,
    0,
  );
  await f.call("/api/skills/alpha", "PUT", { content: text("## State\nKeep progress") }, a);
  await f.call("/api/skills/alpha/state", "PUT", { content: "progress", revision: 0 }, a);
  const withState = await start();
  const stateRead = await read(withState.check);
  assert.deepEqual(stateRead.state, { content: "progress" });
  assert.match(stateRead.next, /do not call save_state/);
  const columns = (
    await f.DB.prepare("PRAGMA table_info(skill_checks)").all<{ type: string; name: string }>()
  ).results;
  assert.deepEqual(
    columns
      .filter((c) => c.type.toUpperCase() === "TEXT")
      .map((c) => c.name)
      .sort(),
    ["id", "result", "skillId", "tool"],
  );
  const rows = (await f.DB.prepare("SELECT * FROM skill_checks").all()).results;
  assert.equal(JSON.stringify(rows).includes(resultWithout), false);
  await f.call("/api/skills/alpha", "DELETE", undefined, a);
  const finalCount = await f.DB.prepare("SELECT COUNT(*) n FROM skill_checks").first<{
    n: number;
  }>();
  assert.ok(finalCount);
  assert.equal(finalCount.n, 0);
});
