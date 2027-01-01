import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";
import { parseSkill } from "../worker/skills";

const skillWith = (value: string) => `---\nname: my-voice\ndescription: ${value}\n---\nBody`;

for (const [label, value, expected] of [
  ["folded", ">\n  Use for\n  writing", "Use for writing"],
  ["folded strip", ">-\n  Use for\n  writing", "Use for writing"],
  ["literal strip", "|-\n  Use for\n  writing", "Use for\nwriting"],
  ["paragraphs", ">\n  First paragraph\n\n  Second paragraph", "First paragraph\nSecond paragraph"],
  [
    "indented list",
    ">\n  Use for:\n    - writing\n    - editing\n  Done",
    "Use for:\n  - writing\n  - editing\nDone",
  ],
  ["explicit indent", "|2\n  First\n    Second", "First\n  Second"],
  ["block header comment", "> # version 9\n  Use for\n  writing", "Use for writing"],
  ["continuation comment", "Use for\n  writing # comment\n  today", "Use for writing today"],
  ["next line", "\n  Use for\n  writing", "Use for writing"],
  ["plain wrapped", "Use for\n  writing", "Use for writing"],
  ["double quoted wrapped", '"Use for\n  writing"', "Use for writing"],
  ["single quoted wrapped", "'Use for\n  writing'", "Use for writing"],
  ["following key", ">\n  Use for\n  writing\nlicense: MIT", "Use for writing"],
  ["plain colon", "Use when: x", "Use when: x"],
  ["double quoted", '"Use when: x"', "Use when: x"],
  ["single quoted", "'It''s useful'", "It's useful"],
  ["comment", "text # comment", "text"],
  ["quoted, then a blank line", '"Use for writing"\n\nlicense: MIT', "Use for writing"],
] as const) {
  test(`skill description: ${label}`, () => {
    assert.equal(parseSkill("my-voice", skillWith(value)).description, expected);
  });
}

test("skill description handles CRLF", () => {
  assert.equal(
    parseSkill("my-voice", skillWith(">\n  Use for\n  writing").replace(/\n/g, "\r\n")).description,
    "Use for writing",
  );
});

test("skill description rejects empty, duplicate, malformed and oversized values", () => {
  for (const value of [
    ">\nlicense: MIT",
    ">",
    "\nlicense: MIT",
    "first\ndescription: second",
    '"unfinished',
  ]) {
    assert.throws(
      () => parseSkill("my-voice", skillWith(value)),
      /Description must be 1 to 1024 characters/,
    );
  }
  assert.equal(
    parseSkill("my-voice", skillWith(`>\n  ${"x".repeat(511)}\n  ${"x".repeat(512)}`)).description
      .length,
    1024,
  );
  assert.throws(
    () => parseSkill("my-voice", skillWith(`>\n  ${"x".repeat(512)}\n  ${"x".repeat(512)}`)),
    /Description must be 1 to 1024 characters/,
  );
});

test("skills API lists the full folded description", async (t) => {
  const f = await fixture(t),
    a = await f.account("multiline@example.test");
  const response = await f.call(
    "/api/skills/my-voice",
    "PUT",
    { content: skillWith(">\n  Use for\n  writing") },
    a,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const list: { skills: { description: string }[] } = await (
    await f.call("/api/skills", "GET", undefined, a)
  ).json();
  assert.equal(list.skills[0].description, "Use for writing");
});

const text = (line: string) => `---\nname: my-voice\ndescription: Use for writing\n---\n${line}\n`;
test("skills version history, isolation, validation and settings", async (t) => {
  const f = await fixture(t),
    a = await f.account("alice@example.test"),
    b = await f.account("bob@example.test");
  const save = async (content: string) => {
    const r = await f.call("/api/skills/my-voice", "PUT", { content }, a);
    assert.equal(r.status, 200, await r.clone().text());
    return (await r.json()) as { version: number; diff: string; changed: boolean };
  };
  const v1 = await save(text("First"));
  assert.equal(v1.version, 1);
  assert.match(v1.diff, /\+First/);
  const v2 = await save(text("Second"));
  assert.equal(v2.version, 2);
  assert.match(v2.diff, /-First/);
  assert.match(v2.diff, /\+Second/);
  assert.equal((await save(text("Second"))).changed, false);
  assert.equal(
    (
      await f.call(
        "/api/skills/my-voice",
        "PUT",
        { content: text("x").replace("my-voice", "other") },
        a,
      )
    ).status,
    400,
  );
  const versions: { versions: { version: number }[] } = await (
    await f.call("/api/skills/my-voice/versions", "GET", undefined, a)
  ).json();
  assert.deepEqual(
    versions.versions.map((v) => v.version),
    [2, 1],
  );
  const history: { version: { diff: string } } = await (
    await f.call("/api/skills/my-voice/versions/2", "GET", undefined, a)
  ).json();
  assert.match(history.version.diff, /-First/);
  assert.equal((await f.call("/api/skills/my-voice", "GET", undefined, b)).status, 404);
  assert.deepEqual(await (await f.call("/api/settings", "GET", undefined, a)).json(), {
    updateMode: "auto",
    excerpts: false,
    cleanupFrequency: "monthly",
  });
  assert.deepEqual(
    await (
      await f.call("/api/settings", "PUT", { updateMode: "confirm", excerpts: true }, a)
    ).json(),
    { updateMode: "confirm", excerpts: true, cleanupFrequency: "monthly" },
  );
  const attack = await f.call("/api/settings", "PUT", { excerpts: false }, a, {
    origin: "https://evil.example",
  });
  assert.equal(attack.status, 403);
  assert.equal(
    ((await (await f.call("/api/settings", "GET", undefined, a)).json()) as { excerpts: boolean })
      .excerpts,
    true,
  );
  const concurrent = await Promise.all(
    ["third", "fourth"].map((content) =>
      f.call("/api/skills/my-voice", "PUT", { content: text(content) }, a),
    ),
  );
  assert.ok(concurrent.every((r) => r.status === 200 || r.status === 409));
  const savedVersions: { versions: { version: number }[] } = await (
    await f.call("/api/skills/my-voice/versions", "GET", undefined, a)
  ).json();
  const count = concurrent.filter((r) => r.status === 200).length;
  assert.equal(savedVersions.versions.length, 2 + count);
  assert.deepEqual(
    savedVersions.versions.map((v) => v.version),
    Array.from({ length: 2 + count }, (_, i) => 2 + count - i),
  );
});
