import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { zipStream } from "../worker/zip";
import worker from "../worker/index";
import { fixture, origin, rpc, token } from "./helpers";

type ToolResult = {
  structuredContent: { upload: string; next: string };
  content: { text: string }[];
  isError: boolean;
};
type Skill = { files: { path: string; digest: string }[]; content: string; version: number };
type Files = Record<string, Uint8Array | string>;
const text = (body = "x", name = "tool") => `---\nname: ${name}\ndescription: test\n---\n${body}\n`;
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const bytesOf = (value: Uint8Array | string) =>
  typeof value === "string" ? new TextEncoder().encode(value) : value;
const zip = async (files: Files) =>
  new Uint8Array(
    await new Response(
      zipStream(Object.entries(files).map(([path, v]) => ({ path, bytes: bytesOf(v) }))),
    ).arrayBuffer(),
  );
const folder = (files: Files, body?: string) =>
  zip(
    Object.fromEntries([
      ["tool/SKILL.md", text(body)],
      ...Object.entries(files).map(([path, v]) => [`tool/${path}`, v]),
    ]),
  );
const LOGO = Uint8Array.from({ length: 1_200_000 }, (_, i) => (i * 7) % 256);
const V1: Files = { "scripts/run.sh": "#!/bin/sh\necho one\n", "logo.png": LOGO, "old.txt": "old" };

async function setup(t: Parameters<typeof fixture>[0]) {
  const f = await fixture(t),
    cookie = await f.account("owner@example.test"),
    { access_token, clientId } = await token(f, cookie, "Codex");
  const r = await f.call(
    "/api/import",
    "POST",
    {
      skills: [{ name: "tool", content: text(), version: 0, files: await f.upload(cookie, V1) }],
    },
    cookie,
  );
  assert.equal(r.status, 200);
  const ask = async (args: Record<string, unknown> = {}, access = access_token) =>
    (
      (await (
        await rpc(f, access, "tools/call", {
          name: "save_skill_files",
          arguments: { name: "tool", version: 1, ...args },
        })
      ).json()) as { result: ToolResult }
    ).result;
  const link = async (args: Record<string, unknown> = {}): Promise<string> => {
    const answer = await ask(args);
    assert.ok(!answer.isError, answer.content[0].text);
    return answer.structuredContent.upload.slice(origin.length);
  };
  // As curl does: no cookie, no origin.
  const send = async (path: string, body: Uint8Array) => {
    const r = await f.call(path, "PUT", body, undefined, { origin: "" });
    return {
      status: r.status,
      body: (await r.json()) as {
        message: string;
        error: string;
        changed: boolean;
        version: number;
        files: unknown;
        diff: string;
      },
    };
  };
  const skill = async () =>
    (
      (await (await f.call("/api/skills/tool", "GET", undefined, cookie)).json()) as {
        skill: Skill;
      }
    ).skill;
  const files = async () =>
    Object.fromEntries((await skill()).files.map((x) => [x.path, x.digest]));
  return { ...f, cookie, clientId, ask, link, send, skill, files };
}

test("an AI saves the text and the files as one version, and an older one brings a removed file back", async (t) => {
  const f = await setup(t);
  const next: Files = {
    "scripts/run.sh": "#!/bin/sh\necho two\n",
    "logo.png": LOGO.slice().reverse(),
    "templates/é.txt": "new\r\n",
    empty: "",
  };
  const saved = await f.send(
    await f.link({ note: "Prints two" }),
    await zip({
      ...Object.fromEntries(Object.entries(next).map(([p, v]) => [`tool/${p}`, v])),
      "tool/SKILL.md": text("changed"),
      "tool/.git/config": "left out",
      "__MACOSX/tool/._run.sh": "left out",
    }),
  );
  assert.equal(saved.status, 200, saved.body.message);
  assert.deepEqual([saved.body.changed, saved.body.version], [true, 2]);
  assert.equal("userId" in saved.body, false);
  assert.deepEqual(saved.body.files, [
    { path: "empty", change: "added" },
    { path: "logo.png", change: "changed" },
    { path: "old.txt", change: "removed" },
    { path: "scripts/run.sh", change: "changed" },
    { path: "templates/é.txt", change: "added" },
  ]);
  assert.match(saved.body.diff, /-x\n\+changed/);
  assert.match(saved.body.message, /no longer has old\.txt.*v1 still has them/);
  assert.equal((await f.skill()).content, text("changed"));
  assert.deepEqual(
    await f.files(),
    Object.fromEntries(Object.entries(next).map(([p, v]) => [p, sha(v)])),
  );
  for (const [path, wanted] of Object.entries(next)) {
    const r = await f.call(
      `/api/skills/tool/files?${new URLSearchParams({ path })}`,
      "GET",
      undefined,
      f.cookie,
    );
    assert.equal(sha(new Uint8Array(await r.arrayBuffer())), sha(wanted), path);
  }
  const { versions }: { versions: { version: number; source: string; note: string }[] } = await (
    await f.call("/api/skills/tool/versions", "GET", undefined, f.cookie)
  ).json();
  assert.deepEqual(
    versions.map((v) => [v.version, v.source, v.note]),
    [
      [2, "mcp", "Prints two"],
      [1, "web", null],
    ],
  );
  await f.call("/api/skills/tool/restore", "POST", { version: 1 }, f.cookie);
  assert.equal((await f.files())["old.txt"], sha("old"));

  const same = await f.send(await f.link({ version: 3 }), await folder(V1));
  assert.deepEqual([same.status, same.body.changed, same.body.version], [200, false, 3]);
  assert.equal((await f.skill()).version, 3);
});

test("nothing is overwritten when Bagaj changed since the AI read the skill", async (t) => {
  const f = await setup(t);
  const mine = await folder({ "scripts/run.sh": "mine" }),
    pending = await f.link();
  await f.call("/api/skills/tool", "PUT", { content: text("theirs") }, f.cookie);
  const late = await f.send(pending, mine);
  assert.deepEqual([late.status, late.body.error], [409, "conflict"]);
  assert.match(late.body.message, /Nothing was saved\..*v2.*v1/);
  const refused = await f.ask();
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /Nothing was saved\..*version 2/);
  // Deleted, then saved again under the same name and number: another skill.
  const again = await f.link({ version: 2 });
  await f.call("/api/skills/tool", "DELETE", undefined, f.cookie);
  for (const body of ["a", "b"])
    await f.call("/api/skills/tool", "PUT", { content: text(body) }, f.cookie);
  assert.equal((await f.send(again, mine)).status, 404);
  assert.deepEqual([(await f.skill()).content, (await f.skill()).files], [text("b"), []]);
});

test("a change that lands while the ZIP is being saved wins", async (t) => {
  const f = await setup(t),
    path = await f.link(),
    batch = f.DB.batch.bind(f.DB);
  let raced = false;
  f.env.DB = {
    exec: (sql: string) => f.DB.exec(sql),
    prepare: (sql: string) => f.DB.prepare(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      const result = await batch(statements);
      if (!raced) {
        raced = true;
        await f.call("/api/skills/tool", "PUT", { content: text("theirs") }, f.cookie);
      }
      return result;
    },
  } as unknown as D1Database;
  const r = await f.send(path, await folder({ "scripts/run.sh": "mine" }));
  assert.deepEqual([raced, r.status, r.body.error], [true, 409, "conflict"]);
  assert.equal((await f.skill()).content, text("theirs"));
  assert.equal((await f.files())["scripts/run.sh"], sha(V1["scripts/run.sh"]));
});

test("a link works once, for ten minutes, for one skill of one account", async (t) => {
  const f = await setup(t),
    other = await f.account("other@example.test"),
    stranger = await token(f, other, "Codex");
  const denied = await f.ask({}, stranger.access_token);
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /not found/);

  const once = await f.link();
  assert.equal((await f.send(once, await folder({ a: "1" }))).status, 200);
  assert.equal((await f.send(once, await folder({ a: "2" }))).status, 404);
  // A refusal uses the link too.
  const wasted = await f.link({ version: 2 });
  assert.equal((await f.send(wasted, new Uint8Array([1]))).status, 400);
  assert.equal((await f.send(wasted, await folder({ a: "2" }))).status, 404);

  const replaced = await f.link({ version: 2 }),
    latest = await f.link({ version: 2 });
  assert.equal((await f.send(replaced, await folder({ a: "2" }))).status, 404);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 601_000 });
  assert.equal((await f.send(latest, await folder({ a: "2" }))).status, 404);
  t.mock.timers.reset();

  // Another skill's folder does not go through.
  const wrong = await f.send(
    await f.link({ version: 2 }),
    await zip({ "tool/SKILL.md": text("x", "another") }),
  );
  assert.equal(wrong.status, 400);
  const cut = await f.link({ version: 2 });
  await f.call(`/api/connections/${f.clientId}`, "DELETE", undefined, f.cookie);
  assert.equal((await f.send(cut, await folder({ a: "2" }))).status, 404);
  for (const path of ["/api/upload/", `/api/upload/${"A".repeat(43)}`])
    assert.equal((await f.send(path, await folder({ a: "2" }))).status, 404);
  assert.equal((await f.skill()).version, 2);
  assert.deepEqual(await f.files(), { a: sha("1") });
});

test("OAuth revocation only cancels links for a matching token and client", async (t) => {
  const f = await setup(t),
    auth = await token(f, f.cookie, "Second"),
    path = await f.link();
  assert.equal(
    (await f.call("/oauth/revoke", "POST", { token: auth.refresh_token, client_id: "wrong" }))
      .status,
    200,
  );
  assert.ok(await f.DB.prepare("SELECT 1 FROM skill_uploads").first());
  assert.equal(
    (await f.call("/oauth/revoke", "POST", { token: auth.refresh_token, client_id: auth.clientId }))
      .status,
    200,
  );
  assert.equal((await f.send(path, await folder({ a: "new" }))).status, 404);
  assert.equal((await f.skill()).version, 1);
});

for (const mode of ["disconnect", "revoke"] as const) {
  test(`${mode} during upload cancels the link before saving`, async (t) => {
    const f = await setup(t),
      auth = await token(f, f.cookie, "Second"),
      path = await f.link();
    const body = await folder({ a: "new" }, "new");
    let release!: () => void, reading!: () => void;
    const started = new Promise<void>((resolve) => (reading = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const stream = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          reading();
          await gate;
          controller.enqueue(body);
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const pending = worker.fetch(
      new Request(origin + path, { method: "PUT", body: stream, duplex: "half" } as RequestInit),
      f.env,
    );
    await started;
    const cut =
      mode === "disconnect"
        ? await f.call(`/api/connections/${f.clientId}`, "DELETE", undefined, f.cookie)
        : await f.call("/oauth/revoke", "POST", {
            token: auth.access_token,
            client_id: auth.clientId,
          });
    assert.equal(cut.status, 200);
    release();
    const result = await pending;
    assert.equal(result.status, 404, await result.clone().text());
    assert.equal((await f.skill()).version, 1);
    assert.equal((await f.skill()).content, text());
    assert.equal((await f.files())["scripts/run.sh"], sha(V1["scripts/run.sh"]));
    assert.equal((await f.send(path, body)).status, 404);
  });
}

test("a large image zipped with the command Bagaj gives is saved", async (t) => {
  const f = await setup(t),
    dir = await mkdtemp(join(tmpdir(), "bagaj-")),
    image = randomBytes(5 * 1024 * 1024);
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "tool"));
  await writeFile(join(dir, "tool/SKILL.md"), text("new"));
  await writeFile(join(dir, "tool/image.png"), image);
  execFileSync("python3", ["-m", "zipfile", "-c", "tool-new.zip", "tool/"], { cwd: dir });
  const result = await f.send(await f.link(), await readFile(join(dir, "tool-new.zip")));
  assert.equal(result.status, 200, result.body.message);
  assert.deepEqual(await f.files(), { "image.png": sha(image) });
});

test("a hostile or incomplete ZIP saves nothing", async (t) => {
  const f = await setup(t);
  const main = { "tool/SKILL.md": text("new") };
  const link = await zip({ ...main, "tool/link": "/etc/passwd" }),
    // Second entry of the central directory: says that it is a symbolic link.
    entry = Buffer.from(link).indexOf(
      Buffer.from([0x50, 0x4b, 1, 2]),
      Buffer.from(link).indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 4,
    );
  new DataView(link.buffer).setUint16(entry + 40, 0o120777, true);
  const lying = await zip({ ...main, "tool/big": new Uint8Array(1000) }),
    big = Buffer.from(lying).lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  new DataView(lying.buffer).setUint32(big + 24, 10, true);
  const cases: [string, Uint8Array, number][] = [
    ["not a ZIP", bytesOf("hello"), 400],
    ["empty", new Uint8Array(), 400],
    ["no SKILL.md", await zip({ "tool/a": "x" }), 400],
    ["symbolic link", link, 400],
    ["more bytes than announced", lying, 400],
    ["outside the folder", await zip({ ...main, "other/a": "x" }), 400],
    ["a skill inside", await zip({ ...main, "tool/sub/SKILL.md": text() }), 400],
    ["text not UTF-8", await zip({ "tool/SKILL.md": new Uint8Array([255, 254, 1]) }), 400],
    ["text too long", await zip({ "tool/SKILL.md": text("x".repeat(65536)) }), 400],
    [
      "too many files",
      await zip({
        ...main,
        ...Object.fromEntries(Array.from({ length: 512 }, (_, i) => [`tool/${i}`, ""])),
      }),
      413,
    ],
    [
      "a file too large",
      await zip({ ...main, "tool/a": new Uint8Array(10 * 1024 * 1024 + 1) }),
      413,
    ],
    ["a ZIP too large", new Uint8Array(17 * 1024 * 1024 + 1), 413],
    [
      "a skill too large",
      await zip({
        ...main,
        "tool/a": new Uint8Array(8 * 1024 * 1024),
        "tool/b": new Uint8Array(8 * 1024 * 1024),
      }),
      413,
    ],
  ];
  for (const path of [
    "tool/../../a",
    "/tool/a",
    "tool/a//b",
    "tool/./a",
    "tool/C:a",
    "tool/run.sh.",
    "tool/a\u202egnp.sh",
  ])
    cases.push([JSON.stringify(path), await zip({ ...main, [path]: "x" }), 400]);
  cases.push([
    "same file twice",
    await zip({ ...main, "tool/Run.sh": "1", "tool/run.sh": "2" }),
    400,
  ]);
  const before = await f.skill(),
    stored = async () =>
      (await f.DB.prepare("SELECT digest FROM files ORDER BY digest").all()).results;
  const kept = await stored();
  for (const [label, body, status] of cases) {
    const r = await f.send(await f.link(), body);
    assert.equal(r.status, status, `${label}: ${r.body.message}`);
    assert.match(r.body.message, /^Nothing was saved\. /, label);
  }
  assert.deepEqual(await f.skill(), before);
  assert.deepEqual(await stored(), kept);
  // A ZIP of the folder's content, without the folder itself, is fine.
  assert.equal(
    (await f.send(await f.link(), await zip({ "SKILL.md": text(), "scripts/a.sh": "x" }))).status,
    200,
  );
});

test("the quota refuses the whole save, without a word about plans", async (t) => {
  const f = await setup(t),
    big = (n: number) => new Uint8Array(9 * 1024 * 1024).fill(n);
  const first = await f.send(await f.link(), await folder({ ...V1, big: big(1) }));
  assert.equal(first.status, 200, first.body.message);
  const second = await f.send(
    await f.link({ version: 2 }),
    await folder({ ...V1, big: big(2) }, "new"),
  );
  assert.equal(second.status, 200, second.body.message);
  const usage = async () =>
    ((await (await f.call("/api/usage", "GET", undefined, f.cookie)).json()) as { files: number })
      .files;
  const used = await usage();
  const full = await f.send(
    await f.link({ version: 3 }),
    await folder({ ...V1, big: big(3), small: "s" }),
  );
  assert.deepEqual([full.status, full.body.error], [409, "limit_reached"]);
  assert.match(
    full.body.message,
    /^Nothing was saved\. Your limit is 20 MB of files\. You use 19\.1 MB/,
  );
  assert.doesNotMatch(full.body.message, /plus|plan|upgrade|http/i);
  assert.equal(await usage(), used);
  assert.equal((await f.skill()).version, 3);
  assert.equal((await f.files()).big, sha(big(2)));

  for (const name of ["pad-a", "pad-b", "pad-c"]) {
    const r = await f.call(
      `/api/skills/${name}`,
      "PUT",
      { content: text("x".repeat(48_000), name) },
      f.cookie,
    );
    assert.equal(r.status, 200);
  }
  const long = await f.send(await f.link({ version: 3 }), await folder({}, "x".repeat(20_000)));
  assert.deepEqual([long.status, long.body.error], [409, "limit_reached"]);
  assert.match(
    long.body.message,
    /^Nothing was saved\. Your limit is 25 skills and 150,000 characters/,
  );
  assert.doesNotMatch(long.body.message, /plus|plan|upgrade|http/i);
});

test("a folder of 511 small files costs few queries", async (t) => {
  const f = await setup(t),
    path = await f.link(),
    many = Object.fromEntries(Array.from({ length: 511 }, (_, i) => [`f/${i}.txt`, `${i}`]));
  const queries: string[] = [];
  f.env.DB = {
    exec: (sql: string) => f.DB.exec(sql),
    prepare: (sql: string) => {
      queries.push(sql);
      return f.DB.prepare(sql);
    },
    batch: (statements: D1PreparedStatement[]) => f.DB.batch(statements),
  } as unknown as D1Database;
  const r = await f.send(path, await folder(many));
  assert.equal(r.status, 200, r.body.message);
  // Cloudflare's free plan allows 50 for one request, and signing in already takes half of them.
  const own = queries.filter((sql) => !/pragma|sqlite_master/i.test(sql)).length;
  assert.ok(own < 20, `${own}`);
  assert.equal(Object.keys(await f.files()).length, 511);
});

test("a new line that looks like a key waits for the user's word", async (t) => {
  const f = await setup(t),
    key = `API_KEY = "${"k3y".repeat(8)}"`,
    withKey = await folder({ ...V1, "scripts/run.sh": `#!/bin/sh\n${key}\n` });
  const refused = await f.send(await f.link(), withKey);
  assert.deepEqual([refused.status, refused.body.error], [409, "possible_secret"]);
  assert.match(refused.body.message, /scripts\/run\.sh line 2/);
  assert.doesNotMatch(refused.body.message, /k3y/);
  assert.equal((await f.skill()).version, 1);
  assert.equal((await f.send(await f.link({ secretsConfirmed: true }), withKey)).status, 200);
  // Already accepted: not asked again while the file stays the same.
  const later = await folder({ ...V1, "scripts/run.sh": `#!/bin/sh\n${key}\n`, more: "x" });
  assert.equal((await f.send(await f.link({ version: 2 }), later)).status, 200);
});

test("the tool says that nothing is saved yet, and how to send the folder", async (t) => {
  const f = await setup(t),
    { structuredContent: answer } = await f.ask();
  assert.match(answer.next, /^Nothing is saved yet\./);
  assert.ok(answer.next.includes(`curl -sS -T tool-new.zip "${answer.upload}"`));
  const row = await f.DB.prepare("SELECT tokenHash FROM skill_uploads").first<{
    tokenHash: string;
  }>();
  assert.ok(row);
  const token = answer.upload.split("/").at(-1);
  assert.ok(token);
  assert.equal(row.tokenHash, sha(token));
});

test("storing a large file does not get slower with each file the account already has", async (t) => {
  const f = await setup(t),
    prepare = (query: string) => {
      if (query.startsWith("INSERT INTO file_parts")) sql = query;
      return f.DB.prepare(query);
    };
  let sql = "";
  Object.assign(f.env, {
    DB: {
      prepare,
      batch: (all: D1PreparedStatement[]) => f.DB.batch(all),
      exec: (query: string) => f.DB.exec(query),
    },
  });
  assert.equal((await f.send(await f.link(), await folder({ "a.txt": "a" }))).status, 200);
  const { results } = await f.DB.prepare("EXPLAIN QUERY PLAN " + sql)
    .bind("[]", "u")
    .all<{ detail: string }>();
  // The megabyte sent is read once, then its file is found by its key; the other way round overloads D1.
  assert.match(results[0].detail, /^SCAN j /);
  assert.match(results[1].detail, /^SEARCH f .*digest=\?/);
});
