import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { filePathProblem, pathCollisions } from "../worker/file-paths";
import { restoreSkill } from "../worker/skills";
import { readZip } from "../worker/zip";
import { readZipFile } from "../web/src/lib/import";
import { fixture, origin, rpc, token } from "./helpers";

type FileInfo = { path: string; size: number; digest: string };
type NativeSkill = {
  frontmatter: { name: string };
  uri: string;
  resources: { uri: string; digest: string; size: number }[];
};
type RpcResult = {
  result: {
    skills: NativeSkill[];
    skill: NativeSkill;
    contents: { blob?: string; text: string; uri: string }[];
    structuredContent: {
      skill: { files: FileInfo[] };
      text: string;
      nextOffset?: number;
      binary: boolean;
      zip: string;
    };
    content: { text: string }[];
    isError: boolean;
  };
  error: unknown;
};

const text = (name: string, body = "x") => `---\nname: ${name}\ndescription: test\n---\n${body}`;
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const bytesOf = async (response: Response) => {
  assert.equal(response.status, 200, response.status === 200 ? "" : await response.clone().text());
  return new Uint8Array(await response.arrayBuffer());
};
const FOLDER: Record<string, Uint8Array | string> = {
  "scripts/check.py": "#!/usr/bin/env python3\nprint('ok')\n",
  "templates/modèle final.md": "# Été\r\n",
  "assets/logo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]),
  "assets/empty.txt": "",
  "data/large.bin": Uint8Array.from({ length: 2_500_000 }, (_, i) => (i * 31) % 251),
};

async function setup(t: Parameters<typeof fixture>[0], env?: Record<string, string>) {
  const f = await fixture(t, env),
    cookie = await f.account("owner@example.test");
  const get = (path: string, who: string | undefined = cookie) =>
    f.call(path, "GET", undefined, who);
  const save = async (
    name: string,
    files: Record<string, Uint8Array | string>,
    version = 0,
    body = "x",
  ) => {
    const r = await f.call(
      "/api/import",
      "POST",
      {
        skills: [
          { name, content: text(name, body), version, files: await f.upload(cookie, files) },
        ],
      },
      cookie,
    );
    assert.equal(r.status, 200, await r.clone().text());
  };
  const skill = async (name: string) =>
    (
      (await (await get(`/api/skills/${name}`)).json()) as {
        skill: { files: FileInfo[]; content: string };
      }
    ).skill;
  return { ...f, cookie, get, save, skill };
}

test("a hostile path is refused, in the file list and by the server", async (t) => {
  const f = await setup(t);
  const [{ digest }] = await f.upload(f.cookie, { a: "x" });
  const status = async (paths: string[]) =>
    (
      await f.call(
        "/api/import",
        "POST",
        {
          skills: [
            {
              name: "a",
              content: text("a"),
              version: 0,
              files: paths.map((path) => ({ path, digest })),
            },
          ],
        },
        f.cookie,
      )
    ).status;
  for (const path of [
    "",
    "/a",
    "a/",
    "a//b",
    "a/../b",
    "../b",
    "a/./b",
    "a\\b",
    "C:a",
    "a\0b",
    "a\nb",
    ".GIT/config",
    "NODE_MODULES/x",
    "__macosx/x",
    ".ds_store",
    "SKILL.md",
    "x/sKiLl.Md",
    "a\u200b",
    "a\u202egnp.sh",
    "a\ud800",
    "run.sh.",
    "run.sh ",
    "é".repeat(201),
    Array(10).fill("a").join("/"),
  ]) {
    assert.ok(filePathProblem(path), JSON.stringify(path));
    assert.equal(await status([path]), 400, JSON.stringify(path));
  }
  for (const paths of [
    ["Run.sh", "run.sh"],
    ["a", "a/b"],
    ["a/b", "A"],
    ["é", "e\u0301"],
  ]) {
    const taken = pathCollisions();
    assert.deepEqual(paths.map(taken), [false, true]);
    assert.equal(await status(paths), 400, paths.join());
  }
  assert.equal(await status(["café/template.txt", "scripts/run.sh", "scripts/.env.example"]), 200);
});

test("import then export gives a byte-identical folder", async (t) => {
  const f = await setup(t);
  await f.save("full", FOLDER);
  const zip = await bytesOf(await f.get("/api/export"));
  const entries = readZip(zip);
  assert.deepEqual(
    entries.map((e) => e.path).sort(),
    ["SKILL.md", ...Object.keys(FOLDER)].map((p) => `full/${p}`).sort(),
  );
  for (const entry of entries) {
    const wanted = FOLDER[entry.path.slice(5)] ?? text("full");
    assert.equal(sha(await entry.read(10 ** 7)), sha(wanted), entry.path);
  }
  // What the browser reads back is what the account holds.
  const [found] = await readZipFile(new Blob([zip as BlobPart]));
  const preview: { items: { status: string }[] } = await (
    await f.call(
      "/api/import/preview",
      "POST",
      {
        skills: [
          { content: found.text, files: found.files.map(({ path, digest }) => ({ path, digest })) },
        ],
      },
      f.cookie,
    )
  ).json();
  assert.equal(preview.items[0].status, "identical");

  if (spawnSync("unzip", ["-v"]).error) return t.skip("unzip is not installed");
  const dir = mkdtempSync(join(tmpdir(), "bagaj-files-"));
  try {
    writeFileSync(join(dir, "e.zip"), zip);
    assert.equal(spawnSync("unzip", ["-t", join(dir, "e.zip")]).status, 0);
    const list = spawnSync("unzip", ["-Z", join(dir, "e.zip")]).stdout.toString();
    assert.match(list, /-rwxr-xr-x .*check\.py/);
    assert.match(list, /-rw-r--r-- .*logo\.png/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a version keeps its files: text saves, new folders and restores", async (t) => {
  const f = await setup(t);
  await f.save("a", { "run.sh": "one", "old.txt": "old" });
  const first = (await f.skill("a")).files;
  assert.deepEqual(
    first.map((x: FileInfo) => [x.path, x.size, x.digest]),
    [
      ["old.txt", 3, sha("old")],
      ["run.sh", 3, sha("one")],
    ],
  );
  await f.call("/api/skills/a", "PUT", { content: text("a", "new text") }, f.cookie);
  assert.deepEqual((await f.skill("a")).files, first);
  await f.save("a", { "run.sh": "two", "new.txt": "new" }, 2, "new text");
  const v3 = (
    (await (await f.get("/api/skills/a/versions/3")).json()) as {
      version: { fileChanges: unknown[] };
    }
  ).version;
  assert.deepEqual(v3.fileChanges, [
    { path: "new.txt", change: "added" },
    { path: "old.txt", change: "removed" },
    { path: "run.sh", change: "changed" },
  ]);
  const restore = async (version: unknown) =>
    f.call("/api/skills/a/restore", "POST", { version }, f.cookie);
  const restored: { changed: boolean; version: number } = await (await restore(1)).json();
  assert.deepEqual([restored.changed, restored.version], [true, 4]);
  const now = await f.skill("a");
  assert.equal(now.content, text("a"));
  assert.deepEqual(now.files, first);
  assert.equal(
    new TextDecoder().decode(await bytesOf(await f.get("/api/skills/a/files?path=run.sh"))),
    "one",
  );
  assert.equal(
    new TextDecoder().decode(
      await bytesOf(await f.get("/api/skills/a/files?path=run.sh&version=3")),
    ),
    "two",
  );
  assert.equal(((await (await restore(4)).json()) as { changed: boolean }).changed, false);
  assert.equal((await restore(99)).status, 404);
  assert.equal((await restore("1 OR 1")).status, 404);
});

test("another account reads, references and restores nothing", async (t) => {
  const f = await setup(t),
    other = await f.account("other@example.test");
  await f.save("a", { "secret.txt": "private" });
  await f.call("/api/skills/a", "PUT", { content: text("a", "mine") }, other);
  assert.equal((await f.get("/api/skills/a/files?path=secret.txt", other)).status, 404);
  assert.equal((await f.get("/api/skills/a/files?path=secret.txt", "")).status, 401);
  assert.equal((await f.call("/api/files", "PUT", new Uint8Array([1]))).status, 401);
  const stolen = await f.call(
    "/api/import",
    "POST",
    {
      skills: [
        {
          name: "b",
          content: text("b"),
          version: 0,
          files: [{ path: "x", digest: sha("private"), size: 7 }],
        },
      ],
    },
    other,
  );
  assert.equal(stolen.status, 409);
  const refusal: { error: string; names: string[] } = await stolen.json();
  assert.deepEqual([refusal.error, refusal.names], ["missing_files", ["b"]]);
  assert.equal((await f.get("/api/skills/b", other)).status, 404);
});

test("a file is served as bytes to download, never as a page", async (t) => {
  const f = await setup(t);
  await f.save("a", { "docs/é'page.html": "<script>alert(1)</script>" });
  const r = await f.get(`/api/skills/a/files?path=${encodeURIComponent("docs/é'page.html")}`);
  assert.equal(r.headers.get("content-type"), "application/octet-stream");
  assert.equal(
    r.headers.get("content-disposition"),
    "attachment; filename*=UTF-8''%C3%A9%27page.html",
  );
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("cache-control") ?? "", /no-store/);
});

test("a share link serves its own version, and none once revoked", async (t) => {
  const f = await setup(t);
  await f.save("a", { "run.sh": "shared" });
  await f.save("private", { "run.sh": "not shared" });
  const created: { share?: { token: string }; token: string } = await (
    await f.call("/api/shares", "POST", { skills: [{ name: "a", version: 1 }] }, f.cookie)
  ).json();
  const link = created.share?.token ?? created.token;
  await f.save("a", { "run.sh": "later", "later.txt": "x" }, 1);
  const read = (skill: string, path: string) =>
    f.get(`/api/shared/${link}/files?${new URLSearchParams({ skill, path })}`, "");
  const page: { skills: { files: FileInfo[] }[] } = await (
    await f.get(`/api/shared/${link}`, "")
  ).json();
  assert.deepEqual(
    page.skills.map((s) => s.files.map((x) => x.path)),
    [["run.sh"]],
  );
  assert.equal(new TextDecoder().decode(await bytesOf(await read("a", "run.sh"))), "shared");
  assert.equal((await read("a", "later.txt")).status, 404);
  assert.equal((await read("private", "run.sh")).status, 404);
  assert.equal((await f.call(`/api/shares/${link}`, "DELETE", undefined, f.cookie)).status, 200);
  assert.equal((await read("a", "run.sh")).status, 404);
  assert.equal((await f.get(`/api/shared/${link}`, "")).status, 404);
});

test("the quota counts a content once, refuses past it, and frees it with the skill", async (t) => {
  const f = await setup(t);
  const usage = async () => ((await (await f.get("/api/usage")).json()) as { files: number }).files;
  const big = (n: number) => new Uint8Array(9 * 1024 * 1024).fill(n);
  await f.save("a", { one: big(1) });
  await f.save("copy", { same: big(1) });
  assert.equal(await usage(), 9 * 1024 * 1024);
  await f.save("b", { two: big(2) });
  assert.equal(await usage(), 18 * 1024 * 1024);
  const refused = await f.call("/api/files", "PUT", big(3), f.cookie);
  assert.equal(refused.status, 409);
  const body: { error: string; message: string } = await refused.json();
  assert.equal(body.error, "limit_reached");
  assert.match(
    body.message,
    /free plan holds 20 MB of files\. You use 18 MB, and this import does not fit/,
  );
  assert.equal(
    (await f.call("/api/files", "PUT", new Uint8Array(10 * 1024 * 1024 + 1), f.cookie)).status,
    413,
  );
  // A refused import leaves nothing behind that would refuse a smaller one.
  await f.upload(f.cookie, { x: new Uint8Array(1024 * 1024) });
  assert.equal((await f.call("/api/files", "PUT", big(3), f.cookie)).status, 409);
  assert.equal(await usage(), 18 * 1024 * 1024);
  assert.equal((await f.call("/api/skills/b", "DELETE", undefined, f.cookie)).status, 200);
  assert.equal(await usage(), 9 * 1024 * 1024);
  assert.equal(
    (await bytesOf(await f.get("/api/skills/a/files?path=one"))).length,
    9 * 1024 * 1024,
  );
  await f.save("c", { three: big(3) });
});

test("a skill passes neither 511 files nor 16 MB", async (t) => {
  const f = await setup(t, { SELF_HOSTED: "true" });
  const send = (name: string, files: unknown[]) =>
    f.call(
      "/api/import",
      "POST",
      { skills: [{ name, content: text(name), version: 0, files }] },
      f.cookie,
    );
  const [{ digest }] = await f.upload(f.cookie, { x: "x" });
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `f${i}`, digest }));
  assert.equal((await send("a", many(512))).status, 413);
  assert.equal((await send("a", many(511))).status, 200);
  const heavy = await f.upload(f.cookie, {
    a: new Uint8Array(9 * 1024 * 1024).fill(1),
    b: new Uint8Array(9 * 1024 * 1024).fill(2),
  });
  assert.equal((await send("b", heavy)).status, 413);
});

test("Claude gets every file of a skill, with the size and digest announced", async (t) => {
  const f = await setup(t),
    other = await f.account("other@example.test");
  await f.save("full", { ...FOLDER, "a b/100% [x]#?.txt": "odd name" });
  const { access_token } = await token(f, f.cookie, "Claude");
  const call = async (method: string, params = {}, access = access_token) =>
    (await (await rpc(f, access, method, params)).json()) as RpcResult;
  const listed = (await call("skills/list")).result.skills.find(
    (s: NativeSkill) => s.frontmatter.name === "full",
  );
  assert.ok(listed);
  assert.equal(listed.resources.length, 7);
  assert.deepEqual((await call("skills/get", { uri: listed.uri })).result.skill, listed);
  for (const { uri, digest, size } of listed.resources) {
    const [content] = (await call("resources/read", { uri })).result.contents;
    const bytes = Buffer.from(
      content.blob ?? content.text,
      content.blob === undefined ? "utf8" : "base64",
    );
    assert.equal(content.uri, uri);
    assert.equal(bytes.length, size, uri);
    assert.equal(`sha256:${sha(bytes)}`, digest, uri);
  }
  assert.ok(listed.resources.some((r) => r.uri === "skill://full/a%20b/100%25%20[x]%23%3F.txt"));
  assert.ok((await call("resources/read", { uri: "skill://full/nothing.txt" })).error);
  const stranger = await token(f, other, "Claude");
  assert.ok(
    (await call("resources/read", { uri: "skill://full/scripts/check.py" }, stranger.access_token))
      .error,
  );
});

test("the native list stays under the 512 KB Claude reads", async (t) => {
  const f = await setup(t, { SELF_HOSTED: "true" });
  await f.save("small", {});
  const [{ digest }] = await f.upload(f.cookie, { x: "x" });
  const skills = Array.from({ length: 12 }, (_, s) => ({
    name: `s${s}`,
    content: text(`s${s}`),
    version: 0,
    files: Array.from({ length: 511 }, (_, i) => ({ path: `folder/file-${i}.txt`, digest })),
  }));
  assert.equal((await f.call("/api/import", "POST", { skills }, f.cookie)).status, 200);
  const { access_token } = await token(f, f.cookie, "Claude");
  const answer = await (await rpc(f, access_token, "skills/list")).text();
  assert.ok(answer.length < 512 * 1024, `${answer.length}`);
  assert.equal(JSON.parse(answer).result.skills[0].frontmatter.name, "skill-upkeep");
  assert.ok(JSON.parse(answer).result.skills.length > 3);
  // The oldest skill still fits after larger ones that do not.
  assert.ok(
    JSON.parse(answer).result.skills.some((s: NativeSkill) => s.frontmatter.name === "small"),
  );
});

test("a restore is refused when the skill is deleted at the same time", async (t) => {
  const f = await setup(t);
  for (const recreated of [false, true]) {
    await f.save("a", { "run.sh": "one" });
    // Runs right after the restore has read the old version.
    const meanwhile = async () => {
      assert.equal((await f.call("/api/skills/a", "DELETE", undefined, f.cookie)).status, 200);
      if (recreated) await f.save("a", {}, 0, "another skill");
    };
    let first = true;
    const DB = {
      batch: (statements: D1PreparedStatement[]) => f.DB.batch(statements),
      prepare(sql: string) {
        const statement = f.DB.prepare(sql);
        if (!first) return statement;
        first = false;
        return {
          bind: (...values: unknown[]) => ({
            first: async () => {
              const row = await statement.bind(...values).first();
              await meanwhile();
              return row;
            },
          }),
        };
      },
    } as unknown as D1Database;
    const row = await f.DB.prepare("SELECT id FROM user").first<{ id: string }>();
    assert.ok(row);
    const { id } = row;
    await assert.rejects(restoreSkill({ ...f.env, DB }, id, "a", 1), { status: 404 });
    assert.equal((await f.get("/api/export")).status, 200);
    assert.equal((await f.get("/api/skills/a")).status, recreated ? 200 : 404);
    if (recreated) assert.deepEqual((await f.skill("a")).files, []);
  }
});

test("the other AIs read the files with a tool, or fetch the folder with a link", async (t) => {
  const f = await setup(t),
    other = await f.account("other@example.test");
  const long = "é😀".repeat(12_000);
  await f.save("full", { ...FOLDER, "long.txt": long });
  const { access_token } = await token(f, f.cookie, "ChatGPT");
  const tool = async (name: string, args: Record<string, unknown>, access = access_token) =>
    ((await (await rpc(f, access, "tools/call", { name, arguments: args })).json()) as RpcResult)
      .result;
  const skill = await tool("get_skill", { name: "full" });
  assert.equal(skill.structuredContent.skill.files.length, 6);
  assert.match(skill.content[0].text, /scripts\/check\.py \(\d+ bytes\)[\s\S]*get_skill_files/);

  const script = await tool("get_skill_files", { name: "full", path: "scripts/check.py" });
  assert.equal(script.structuredContent.text, FOLDER["scripts/check.py"]);
  assert.equal(script.structuredContent.nextOffset, undefined);
  let read = "",
    offset: number | undefined = 0;
  while (offset !== undefined) {
    const page: { text: string; nextOffset?: number } = (
      await tool("get_skill_files", { name: "full", path: "long.txt", offset })
    ).structuredContent;
    assert.ok(page.text.length <= 30_000);
    assert.doesNotMatch(page.text, /\p{Surrogate}/u);
    read += page.text;
    offset = page.nextOffset;
  }
  assert.equal(read, long);
  const logo = await tool("get_skill_files", { name: "full", path: "assets/logo.png" });
  assert.equal(logo.structuredContent.binary, true);
  assert.equal((await tool("get_skill_files", { name: "full", path: "../x" })).isError, true);
  const stranger = (await token(f, other)).access_token;
  assert.equal((await tool("get_skill_files", { name: "full" }, stranger)).isError, true);

  const { zip } = (await tool("get_skill_files", { name: "full" })).structuredContent;
  const path = zip.slice(origin.length);
  const entries = readZip(await bytesOf(await f.get(path, "")));
  assert.equal(entries.length, 7);
  const last = path.split("/").at(-1);
  assert.ok(last);
  const [payload, mac] = last.split(".");
  const [user, name, version, expires] = JSON.parse(Buffer.from(payload, "base64url").toString());
  const forge = (value: unknown[]) =>
    `/api/download/${Buffer.from(JSON.stringify(value)).toString("base64url")}.${mac}`;
  for (const bad of [
    forge([user, name, version, expires + 1]),
    forge([user, "other", version, expires]),
    `/api/download/${payload}`,
    `/api/download/${payload}.${"A".repeat(43)}`,
    "/api/download/",
  ])
    assert.equal((await f.get(bad, "")).status, 404, bad);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 601_000 });
  assert.equal((await f.get(path, "")).status, 404);
  t.mock.timers.reset();
  assert.equal((await f.get(path, "")).status, 200);
  await f.call("/api/skills/full", "DELETE", undefined, f.cookie);
  assert.equal((await f.get(path, "")).status, 404);
});
