import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { fixture } from "./helpers";
import { makeServer } from "../worker/mcp";

type UserResponse = { user: { id: string } };
type Checks = { tests: { results: { passed: boolean; version: number }[] }[] };
type SkillResponse = { skill: { version: number; content: string } };

const text = (body: string) => `---\nname: alpha\ndescription: A task\n---\n${body}\n`;

test("corrections are replayed without storing answers", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("correction@example.test");
  const { user } = (await (
    await f.call("/api/me", "GET", undefined, cookie)
  ).json()) as UserResponse;
  const server = makeServer(f.env, user.id, "test"),
    client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  const saved = await call("save_skill", {
    name: "alpha",
    content: text("rule"),
    test: { situation: "case", expected: "right" },
  });
  assert.deepEqual((saved.structuredContent as { test: unknown }).test, { number: 1, added: true });
  const start = (await call("skill_test", { step: "start", name: "alpha" })).structuredContent as {
    tests: { expected: string }[];
  };
  assert.deepEqual(start.tests, [{ test: 1, situation: "case" }]);
  assert.doesNotMatch(JSON.stringify(start), /right/);
  assert.equal((await call("skill_test", { step: "compare", name: "alpha" })).isError, true);
  const compare = (
    await call("skill_test", {
      step: "compare",
      name: "alpha",
      answers: [{ test: 1, answer: "private answer" }],
    })
  ).structuredContent as { tests: { expected: string }[] };
  assert.equal(compare.tests[0].expected, "right");
  const record = (
    await call("skill_test", {
      step: "record",
      name: "alpha",
      version: 1,
      results: [{ test: 1, passed: true }],
    })
  ).structuredContent as { passed: number };
  assert.equal(record.passed, 1);
  const checks = (await (
    await f.call("/api/skills/alpha/checks", "GET", undefined, cookie)
  ).json()) as Checks;
  assert.equal(checks.tests[0].results[0].passed, true);
  assert.doesNotMatch(JSON.stringify(checks), /private answer/);
  const duplicate = (
    await call("save_skill", {
      name: "alpha",
      content: text("rule"),
      test: { situation: " case ", expected: " right " },
    })
  ).structuredContent as { changed: boolean; test: unknown };
  assert.equal(duplicate.changed, false);
  assert.deepEqual(duplicate.test, { number: 1, added: false });
  const invalid = await call("save_skill", {
    name: "alpha",
    content: text("invalid"),
    test: { situation: " ", expected: "x" },
  });
  assert.equal(invalid.isError, true);
  assert.equal(
    ((await (await f.call("/api/skills/alpha", "GET", undefined, cookie)).json()) as SkillResponse)
      .skill.version,
    1,
  );
  const changed = (
    await call("save_skill", {
      name: "alpha",
      content: text("new rule"),
      test: { situation: "case 2", expected: "right 2" },
    })
  ).structuredContent as { next: string };
  assert.match(changed.next, /1 test from earlier corrections/);
  assert.match(changed.next, /skill_cleanup/);
  const newChecks = (await (
    await f.call("/api/skills/alpha/checks", "GET", undefined, cookie)
  ).json()) as Checks;
  assert.equal(newChecks.tests[0].results[0].version, 1);
  assert.equal(newChecks.tests[1].results.length, 0);
  const partial = (
    await call("skill_test", {
      step: "record",
      name: "alpha",
      version: 1,
      results: [{ test: 1, passed: true }],
    })
  ).structuredContent as { missing: number[]; message: string };
  assert.deepEqual(partial.missing, [2]);
  assert.match(partial.message, /incomplete/);
  assert.doesNotMatch(partial.message, /the test passed|all .* tests passed/);
  assert.equal(
    (
      await call("skill_test", {
        step: "compare",
        name: "alpha",
        answers: [{ test: 1, answer: "yes" }],
      })
    ).isError,
    true,
  );
  assert.equal(
    (
      await call("skill_test", {
        step: "record",
        name: "alpha",
        version: 3,
        results: [{ test: 1, passed: false }],
      })
    ).isError,
    true,
  );
  await call("skill_test", {
    step: "record",
    name: "alpha",
    version: 1,
    results: [{ test: 1, passed: false }],
  });
  assert.equal(
    ((await (await f.call("/api/skills/alpha/checks", "GET", undefined, cookie)).json()) as Checks)
      .tests[0].results[0].passed,
    false,
  );
  const otherCookie = await f.account("correction-other@example.test");
  const otherId = (
    (await (await f.call("/api/me", "GET", undefined, otherCookie)).json()) as UserResponse
  ).user.id;
  const otherServer = makeServer(f.env, otherId),
    otherClient = new Client({ name: "other", version: "1" });
  const [x, y] = InMemoryTransport.createLinkedPair();
  await Promise.all([otherServer.connect(x), otherClient.connect(y)]);
  t.after(async () => {
    await otherClient.close();
    await otherServer.close();
  });
  for (const step of ["start", "compare", "record"])
    assert.equal(
      (
        await otherClient.callTool({
          name: "skill_test",
          arguments: {
            step,
            name: "alpha",
            answers: [{ test: 1, answer: "a" }],
            version: 1,
            results: [{ test: 1, passed: true }],
          },
        })
      ).isError,
      true,
    );
  assert.equal(
    (await f.call("/api/skills/alpha/checks", "GET", undefined, otherCookie)).status,
    404,
  );
  assert.equal(
    (await f.call("/api/skills/alpha/tests/1", "DELETE", undefined, otherCookie)).status,
    404,
  );
  assert.equal(
    (await f.call("/api/skills/alpha/tests/1", "DELETE", undefined, cookie)).status,
    200,
  );
  assert.equal(
    (await f.call("/api/skills/alpha/tests/1", "DELETE", undefined, cookie)).status,
    404,
  );
  const resultsCount = await f.DB.prepare("SELECT COUNT(*) n FROM skill_test_results").first<{
    n: number;
  }>();
  assert.ok(resultsCount);
  assert.equal(resultsCount.n, 0);
  await f.call("/api/skills/alpha", "DELETE", undefined, cookie);
  const testsCount = await f.DB.prepare("SELECT COUNT(*) n FROM skill_tests").first<{
    n: number;
  }>();
  assert.ok(testsCount);
  assert.equal(testsCount.n, 0);
});

test("test limit prevents saving a correction", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("limit@example.test");
  const { user } = (await (
    await f.call("/api/me", "GET", undefined, cookie)
  ).json()) as UserResponse;
  const server = makeServer(f.env, user.id),
    client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  for (let i = 0; i < 30; i++) {
    const r = await client.callTool({
      name: "save_skill",
      arguments: {
        name: "alpha",
        content: text("rule"),
        test: { situation: `case ${i}`, expected: "right" },
      },
    });
    assert.equal(r.isError, undefined);
  }
  const rejected = await client.callTool({
    name: "save_skill",
    arguments: {
      name: "alpha",
      content: text("changed"),
      test: { situation: "overflow", expected: "right" },
    },
  });
  assert.equal(rejected.isError, true);
  assert.match(JSON.stringify(rejected.content), /30 tests/);
  const skill = (await (
    await f.call("/api/skills/alpha", "GET", undefined, cookie)
  ).json()) as SkillResponse;
  assert.equal(skill.skill.version, 1);
  assert.equal(skill.skill.content, text("rule"));
});
