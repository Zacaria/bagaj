import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";

const text = (line: string) => `---\nname: my-voice\ndescription: Use for writing\n---\n${line}\n`;
test("skills version history, isolation, validation and settings", async (t) => {
  const f = await fixture(t),
    a = await f.account("alice@example.test"),
    b = await f.account("bob@example.test");
  const save = async (content: string) => {
    const r = await f.call("/api/skills/my-voice", "PUT", { content }, a);
    assert.equal(r.status, 200, await r.clone().text());
    return (await r.json()) as any;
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
  const versions: any = await (
    await f.call("/api/skills/my-voice/versions", "GET", undefined, a)
  ).json();
  assert.deepEqual(
    versions.versions.map((v: any) => v.version),
    [2, 1],
  );
  const history: any = await (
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
    ((await (await f.call("/api/settings", "GET", undefined, a)).json()) as any).excerpts,
    true,
  );
  const concurrent = await Promise.all(
    ["third", "fourth"].map((content) =>
      f.call("/api/skills/my-voice", "PUT", { content: text(content) }, a),
    ),
  );
  assert.ok(concurrent.every((r) => r.status === 200 || r.status === 409));
  const savedVersions: any = await (
    await f.call("/api/skills/my-voice/versions", "GET", undefined, a)
  ).json();
  const count = concurrent.filter((r) => r.status === 200).length;
  assert.equal(savedVersions.versions.length, 2 + count);
  assert.deepEqual(
    savedVersions.versions.map((v: any) => v.version),
    Array.from({ length: 2 + count }, (_, i) => 2 + count - i),
  );
});
