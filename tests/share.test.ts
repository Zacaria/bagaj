import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./helpers";
import { MAX_SKILLS, MAX_TEXT_BYTES } from "../worker/import-limits";
import { createShare } from "../worker/shares";

type UserResponse = { user: { id: string } };
type Share = { token: string; skills: { name: string; version: number }[] };

const text = (name: string, description = "shared description", body = "shared text") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;

test("shared snapshots expose only selected content, survive edits, and can be imported and revoked", async (t) => {
  const f = await fixture(t),
    a = await f.account("private-owner@example.test"),
    b = await f.account("recipient@example.test");
  const user = ((await (await f.call("/api/me", "GET", undefined, a)).json()) as UserResponse).user;
  const shared = text("alpha", "shared description", "shared text\n## State\nKeep progress");
  await f.call(
    "/api/skills/alpha",
    "PUT",
    {
      content: text("alpha", "old description", "old-private-marker"),
      note: "note-private-marker",
    },
    a,
  );
  await f.call("/api/skills/alpha", "PUT", { content: shared, note: "note-private-marker" }, a);
  assert.equal(
    (
      await f.call(
        "/api/skills/alpha/context",
        "PUT",
        { projects: ["context-private-marker"], ais: ["Claude"] },
        a,
      )
    ).status,
    200,
  );
  await f.call("/api/skills/other", "PUT", { content: text("other", "other-private-marker") }, a);
  assert.equal(
    (
      await f.call(
        "/api/skills/alpha/state",
        "PUT",
        { content: "state-private-marker", revision: 0 },
        a,
      )
    ).status,
    200,
  );
  const skill = await f.DB.prepare("SELECT id FROM skills WHERE userId=? AND name='alpha'")
    .bind(user.id)
    .first<{ id: string }>();
  assert.ok(skill);
  await f.DB.prepare("INSERT INTO skill_images(skillId,type,data,updatedAt) VALUES(?,?,?,?)")
    .bind(skill.id, "image/png", new Uint8Array([1, 2]), 1)
    .run();
  await f.DB.prepare("INSERT INTO skill_checks(id,skillId,tool,createdAt) VALUES(?,?,?,?)")
    .bind("check-private-marker", skill.id, "tool-private-marker", 1)
    .run();
  await f.DB.prepare(
    "INSERT INTO skill_tests(skillId,number,situation,expected,createdAt) VALUES(?,?,?,?,?)",
  )
    .bind(skill.id, 1, "situation-private-marker", "expected-private-marker", 1)
    .run();
  const create = await f.call(
    "/api/shares",
    "POST",
    { skills: [{ name: "alpha", version: 2 }] },
    a,
  );
  assert.equal(create.status, 200, await create.clone().text());
  const { share } = (await create.json()) as { share: Share };
  assert.match(share.token, /^[\w-]{43}$/);
  assert.deepEqual(share.skills, [{ name: "alpha", version: 2 }]);
  const response = await f.call(`/api/shared/${share.token}`);
  const raw = await response.text();
  for (const marker of [
    "old-private-marker",
    "note-private-marker",
    "state-private-marker",
    "situation-private-marker",
    "expected-private-marker",
    "other-private-marker",
    "private-owner@example.test",
    user.id,
    skill.id,
    "check-private-marker",
    "tool-private-marker",
    "context-private-marker",
    '"ais"',
  ])
    assert.ok(!raw.includes(marker), marker);
  assert.deepEqual(JSON.parse(raw), {
    skills: [{ name: "alpha", description: "shared description", content: shared, files: [] }],
  });
  await f.call(
    "/api/skills/alpha",
    "PUT",
    { content: text("alpha", "new description", "new content") },
    a,
  );
  assert.deepEqual(await (await f.call(`/api/shared/${share.token}`)).json(), JSON.parse(raw));
  const preview: { items: { status: string }[] } = await (
    await f.call("/api/import/preview", "POST", { skills: [{ content: shared, files: [] }] }, b)
  ).json();
  assert.equal(preview.items[0].status, "new");
  assert.deepEqual(
    await (
      await f.call(
        "/api/import",
        "POST",
        { skills: [{ name: "alpha", content: shared, version: 0, files: [] }] },
        b,
      )
    ).json(),
    { created: 1, updated: 0 },
  );
  assert.equal((await f.call(`/api/shares/${share.token}`, "DELETE", undefined, a)).status, 200);
  const gone = await f.call(`/api/shared/${share.token}`),
    body = await gone.json();
  assert.equal(gone.status, 404);
  assert.deepEqual(body, {
    error: "not_found",
    message: "This link does not exist or was revoked.",
  });
  for (const token of ["x", "x".repeat(43)])
    assert.deepEqual(await (await f.call(`/api/shared/${token}`)).json(), body);
  assert.equal((await f.call(`/api/shares/${share.token}`, "DELETE", undefined, a)).status, 404);
  assert.deepEqual(await (await f.call("/api/shares", "GET", undefined, a)).json(), { shares: [] });
  assert.equal(
    (
      (await (await f.call("/api/skills/alpha", "GET", undefined, b)).json()) as {
        skill: { content: string };
      }
    ).skill.content,
    shared,
  );
});

test("authorization, stale selection, deletion and validation", async (t) => {
  const f = await fixture(t),
    a = await f.account("owner@example.test"),
    b = await f.account("other@example.test");
  for (const name of ["a", "b"])
    await f.call(`/api/skills/${name}`, "PUT", { content: text(name) }, a);
  const selection = [
    { name: "b", version: 1 },
    { name: "a", version: 1 },
  ];
  for (const [method, path, body] of [
    ["GET", "/api/shares", undefined],
    ["POST", "/api/shares", { skills: selection }],
    ["DELETE", "/api/shares/x", undefined],
  ] as const)
    assert.equal((await f.call(path, method, body)).status, 401);
  assert.equal(
    (
      await f.call("/api/shares", "POST", { skills: selection }, a, {
        origin: "https://evil.example.test",
      })
    ).status,
    403,
  );
  for (const skills of [
    null,
    [],
    {},
    [null],
    [{ name: "a", version: 0 }],
    [{ name: "a", version: 1.5 }],
    [
      { name: "a", version: 1 },
      { name: "a", version: 1 },
    ],
  ])
    assert.equal((await f.call("/api/shares", "POST", { skills }, a)).status, 400);
  assert.equal(
    (
      await f.call(
        "/api/shares",
        "POST",
        {
          skills: Array.from({ length: MAX_SKILLS + 1 }, (_, i) => ({ name: `s${i}`, version: 1 })),
        },
        a,
      )
    ).status,
    413,
  );
  for (const cookie of [a, b]) {
    const r = await f.call(
      "/api/shares",
      "POST",
      { skills: [{ name: "a", version: cookie === a ? 2 : 1 }] },
      cookie,
    );
    assert.equal(r.status, 409);
    assert.deepEqual(((await r.json()) as { names: string[] }).names, ["a"]);
    assert.deepEqual(await (await f.call("/api/shares", "GET", undefined, cookie)).json(), {
      shares: [],
    });
  }
  const created: { share: Share } = await (
    await f.call("/api/shares", "POST", { skills: selection }, a)
  ).json();
  const token = created.share.token;
  assert.deepEqual(
    created.share.skills,
    [...selection].sort((x, y) => x.name.localeCompare(y.name)),
  );
  assert.deepEqual(await (await f.call("/api/shares", "GET", undefined, b)).json(), { shares: [] });
  assert.equal((await f.call(`/api/shares/${token}`, "DELETE", undefined, b)).status, 404);
  assert.deepEqual(
    ((await (await f.call("/api/shares", "GET", undefined, a)).json()) as { shares: Share[] })
      .shares[0].skills,
    [...selection].sort((x, y) => x.name.localeCompare(y.name)),
  );
  assert.notEqual((await f.call(`/api/shared/${token}`, "POST", {}, a)).status, 200);
  assert.notEqual((await f.call(`/api/shared/${token}`, "HEAD")).status, 200);
  await f.call("/api/skills/a", "DELETE", undefined, a);
  assert.deepEqual(await (await f.call(`/api/shared/${token}`)).json(), {
    skills: [{ name: "b", description: "shared description", content: text("b"), files: [] }],
  });
  await f.call("/api/skills/b", "DELETE", undefined, a);
  assert.equal((await f.call(`/api/shared/${token}`)).status, 404);
  assert.deepEqual(await (await f.call("/api/shares", "GET", undefined, a)).json(), { shares: [] });
  const stored = async () => (await f.DB.prepare("SELECT token FROM shares").all()).results;
  assert.deepEqual(await stored(), []);
  // Deleting a skill leaves the links that still show another one.
  for (const name of ["a", "b"])
    await f.call(`/api/skills/${name}`, "PUT", { content: text(name) }, a);
  await f.call("/api/shares", "POST", { skills: [{ name: "a", version: 1 }] }, a);
  const kept: { share: Share } = await (
    await f.call("/api/shares", "POST", { skills: [{ name: "b", version: 1 }] }, a)
  ).json();
  await f.call("/api/skills/a", "DELETE", undefined, a);
  assert.deepEqual(await stored(), [{ token: kept.share.token }]);
});

test("active link limit and total UTF-8 bytes", async (t) => {
  const f = await fixture(t),
    a = await f.account("limits@example.test");
  await f.call("/api/skills/a", "PUT", { content: text("a") }, a);
  const skills = [{ name: "a", version: 1 }];
  for (let i = 0; i < 100; i++)
    assert.equal((await f.call("/api/shares", "POST", { skills }, a)).status, 200);
  const limit = await f.call("/api/shares", "POST", { skills }, a);
  assert.equal(limit.status, 409);
  assert.equal(((await limit.json()) as { error: string }).error, "limit_reached");
  const user = ((await (await f.call("/api/me", "GET", undefined, a)).json()) as UserResponse).user;
  await f.DB.prepare("DELETE FROM shares WHERE userId=?").bind(user.id).run();
  const big = "é".repeat(32000);
  const many = Array.from(
    { length: Math.floor(MAX_TEXT_BYTES / (big.length * 2)) + 1 },
    (_, i) => ({ name: `large-${i}`, version: 1 }),
  );
  for (let i = 0; i < many.length; i += 10)
    await f.DB.batch(
      many
        .slice(i, i + 10)
        .map(({ name }) =>
          f.DB.prepare(
            "INSERT INTO skills(id,userId,name,description,content,version,createdAt,updatedAt) VALUES(?,?,?,?,?,1,1,1)",
          ).bind(name, user.id, name, "test", big),
        ),
    );
  assert.equal((await f.call("/api/shares", "POST", { skills: many }, a)).status, 413);
});

test("deletion between preview validation and batch leaves no shared skill", async (t) => {
  const f = await fixture(t),
    a = await f.account("race@example.test");
  await f.call("/api/skills/a", "PUT", { content: text("a") }, a);
  const user = ((await (await f.call("/api/me", "GET", undefined, a)).json()) as UserResponse).user;
  const original = f.env.DB,
    batch = original.batch.bind(original);
  const raced = {
    prepare: original.prepare.bind(original),
    batch: async (statements: D1PreparedStatement[]) => {
      await original.prepare("DELETE FROM skills WHERE name=?").bind("a").run();
      return batch(statements);
    },
  } as D1Database;
  const share = await createShare(raced, user.id, [{ name: "a", version: 1 }]);
  assert.deepEqual(share.skills, []);
  assert.equal((await f.call(`/api/shared/${share.token}`)).status, 404);
  assert.deepEqual(await (await f.call("/api/shares", "GET", undefined, a)).json(), { shares: [] });
});

test("share pages remove third party scripts and prevent indexing", async (t) => {
  const f = await fixture(t),
    html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  // The owner's page shows link addresses: the feedback button must not capture it by itself.
  assert.match(html, /data-project="bagaj"\s+data-screenshot="zone"/);
  f.env.ASSETS = { fetch: async () => new Response(html) } as unknown as NonNullable<
    typeof f.env.ASSETS
  >;
  const response = await f.call("/s/secret");
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(response.headers.get("referrer-policy"), "origin");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.text();
  assert.match(body, /id="root"/);
  assert.doesNotMatch(body, /frictions\.havesomecode\.io|cloudflareinsights|havesome-feedback/);
  const head = await f.call("/s/secret", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("referrer-policy"), "origin");
  assert.equal(await head.text(), "");
  assert.equal(await (await f.call("/")).text(), html);
  assert.equal((await f.call("/api/shared/x")).headers.get("x-robots-tag"), "noindex, nofollow");
});
