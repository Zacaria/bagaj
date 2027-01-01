import test from "node:test";
import assert from "node:assert/strict";
import { readZip, zipStream } from "../worker/zip";
import { withName } from "../worker/frontmatter";
import { parseSkill } from "../worker/skills";
import { fixture } from "./helpers";
import { saveSkill } from "../worker/skills";
import { importSkills } from "../worker/import";
import {
  readFolder,
  readZipFile,
  readGitHub,
  findSecrets,
  findContacts,
  visible,
  isScript,
} from "../web/src/lib/import";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTwoFilesPatch } from "diff";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DiffView } from "../web/src/components/DiffView";

type PreviewItem = {
  name: string;
  status: string;
  version: number | null;
  suggestion: string;
  reason: string;
};

test("exported ZIP passes system unzip", async (t) => {
  const probe = spawnSync("unzip", ["-v"]);
  if (probe.error) return t.skip("unzip is not installed");
  const dir = mkdtempSync(join(tmpdir(), "bagaj-import-"));
  try {
    const file = join(dir, "export.zip");
    writeFileSync(file, await writeZip([{ path: "test/SKILL.md", text: content("test", "😀") }]));
    assert.equal(spawnSync("unzip", ["-t", file]).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hostile archives reject invalid paths, truncation, encryption and inflated bombs", async () => {
  for (const path of ["../x/SKILL.md", "/x/SKILL.md", "..\\\\x/SKILL.md"])
    await assert.rejects(async () => readZip(await writeZip([{ path, text: "x" }])), /unsafe path/);
  const zip = await writeZip([{ path: "x/SKILL.md", text: "hi" }]);
  assert.throws(() => readZip(zip.subarray(0, zip.length - 1)), /invalid|truncated/i);
  const encrypted = zip.slice();
  const central = new DataView(encrypted.buffer).getUint32(encrypted.length - 6, true);
  new DataView(encrypted.buffer).setUint16(central + 8, 0x801, true);
  await assert.rejects(readZip(encrypted)[0].read(65536), /encrypted/);
  await assert.rejects(
    async () =>
      readZip(
        await writeZip(Array.from({ length: 5001 }, (_, i) => ({ path: `x/${i}`, text: "" }))),
      ),
    /5,000/,
  );
  const body = deflateRawSync(Buffer.alloc(50 * 1024 * 1024));
  const original = await writeZip([{ path: "x/SKILL.md", text: "" }]),
    view = new DataView(original.buffer),
    oldCentral = view.getUint32(original.length - 6, true);
  const bomb = new Uint8Array(original.length + body.length);
  bomb.set(original.subarray(0, oldCentral));
  bomb.set(body, oldCentral);
  bomb.set(original.subarray(oldCentral), oldCentral + body.length);
  const b = new DataView(bomb.buffer),
    directory = oldCentral + body.length;
  b.setUint16(8, 8, true);
  b.setUint32(18, body.length, true);
  b.setUint16(directory + 10, 8, true);
  b.setUint32(directory + 20, body.length, true);
  b.setUint32(bomb.length - 6, directory, true);
  const found = await readZipFile(new Blob([bomb]));
  assert.equal(found[0].problem, "Larger than 64 KB.");
});

async function writeZip(files: { path: string; text: string }[]) {
  const entries = files.map(({ path, text }) => ({ path, bytes: new TextEncoder().encode(text) }));
  return new Uint8Array(await new Response(zipStream(entries)).arrayBuffer());
}
const content = (name: string, body = "x") => `---\nname: ${name}\ndescription: test\n---\n${body}`;

test("limits reject the whole batch and report the names that do not fit", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("batch-limit@example.test");
  const me = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  for (let i = 0; i < 24; i++) await saveSkill(f.env, me.user.id, `s${i}`, content(`s${i}`), "web");
  const skills = ["a", "b", "c"].map((name) => ({
    name,
    content: content(name),
    version: 0,
    files: [],
  }));
  const result = await f.call("/api/import", "POST", { skills }, cookie);
  assert.equal(result.status, 409);
  const refusal = (await result.json()) as { names: string[]; message: string };
  assert.deepEqual(refusal.names, ["b", "c"]);
  assert.match(refusal.message, /^Nothing was imported\. .*These 2 skills do not fit: b, c\./);
  const count = await f.DB.prepare("SELECT COUNT(*) AS n FROM skills WHERE userId=?")
    .bind(me.user.id)
    .first<{ n: number }>();
  assert.ok(count);
  assert.equal(count.n, 24);
});

test("500 skills exceeding one megabyte use multiple transactional chunks", async (t) => {
  const f = await fixture(t, { SELF_HOSTED: "true" }),
    cookie = await f.account("big@example.test");
  const skills = Array.from({ length: 500 }, (_, i) => ({
    name: `s${i}`,
    content: content(`s${i}`, "x".repeat(2200)),
    version: 0,
    files: [],
  }));
  const result = await f.call("/api/import", "POST", { skills }, cookie);
  assert.equal(result.status, 200, await result.clone().text());
  assert.deepEqual(await result.json(), { created: 500, updated: 0 });
});

test("concurrent account change never overwrites a skill", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("race@example.test");
  const me = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  const original = f.env.DB;
  const batch = original.batch.bind(original);
  let raced = false;
  f.env.DB = {
    prepare: original.prepare.bind(original),
    batch: async (statements: D1PreparedStatement[]) => {
      if (!raced) {
        raced = true;
        await saveSkill(
          { ...f.env, DB: original },
          me.user.id,
          "race",
          content("race", "concurrent"),
          "web",
        );
      }
      return batch(statements);
    },
  } as D1Database;
  await assert.rejects(
    importSkills(
      f.env,
      me.user.id,
      [{ name: "race", content: content("race", "import"), version: 0, files: [] }],
      undefined,
    ),
    (error: unknown) =>
      typeof error === "object" && error !== null && "status" in error && error.status === 409,
  );
  const saved = await f.DB.prepare("SELECT content FROM skills WHERE userId=? AND name=?")
    .bind(me.user.id, "race")
    .first<{ content: string }>();
  assert.ok(saved);
  assert.equal(saved.content, content("race", "concurrent"));
});

test("preview detects repeated names, account conflicts and invalid names", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("preview@example.test");
  const one = content("one", "saved");
  await f.call("/api/skills/one", "PUT", { content: one }, cookie);
  const texts = [
    content("new"),
    one,
    content("one", "changed"),
    content("other"),
    content("other", "changed"),
    "---\nname: Bad\ndescription: test\n---",
    "---\ndescription: test\n---",
  ];
  const result = await f.call(
    "/api/import/preview",
    "POST",
    { skills: texts.map((content) => ({ content, files: [] })) },
    cookie,
  );
  const items = ((await result.json()) as { items: PreviewItem[] }).items;
  assert.deepEqual(
    items.map((item) => item.status),
    ["new", "identical", "conflict", "new", "conflict", "invalid", "invalid"],
  );
  assert.equal(items[2].version, null);
  assert.equal(items[2].suggestion, "one-2");
  assert.match(items[5].reason, /lowercase/);
  assert.match(items[6].reason, /No name/);
  const existing = (
    (await (
      await f.call(
        "/api/import/preview",
        "POST",
        { skills: [{ content: content("one", "different"), files: [] }] },
        cookie,
      )
    ).json()) as { items: PreviewItem[] }
  ).items[0];
  assert.equal(existing.version, 1);
});

test("updates retain history and note and other accounts stay isolated", async (t) => {
  const f = await fixture(t),
    a = await f.account("first@example.test"),
    b = await f.account("second@example.test");
  await f.call("/api/skills/one", "PUT", { content: content("one", "first") }, a);
  await f.call("/api/skills/one", "PUT", { content: content("one", "other user") }, b);
  const changed = content("one", "updated");
  const result = await f.call(
    "/api/import",
    "POST",
    {
      skills: [
        { name: "one", content: changed, version: 1, files: [] },
        { name: "two", content: withName(content("one"), "two"), version: 0, files: [] },
      ],
      note: "from archive",
    },
    a,
  );
  assert.deepEqual(await result.json(), { created: 1, updated: 1 });
  const history = (
    (await (await f.call("/api/skills/one/versions", "GET", undefined, a)).json()) as {
      versions: { note: string }[];
    }
  ).versions;
  assert.equal(history[0].note, "from archive");
  assert.equal(history.length, 2);
  assert.equal(
    (
      (await (await f.call("/api/skills/one", "GET", undefined, b)).json()) as {
        skill: { content: string };
      }
    ).skill.content,
    content("one", "other user"),
  );
});

test("character limits allow shrinking even when already over the limit", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("chars-import@example.test");
  const me = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  await saveSkill(f.env, me.user.id, "a", content("a", "x"), "web");
  await f.DB.prepare("UPDATE skills SET content=? WHERE userId=? AND name='a'")
    .bind(content("a", "x".repeat(160000)), me.user.id)
    .run();
  const tooBig = await f.call(
    "/api/import",
    "POST",
    { skills: [{ name: "b", content: content("b"), version: 0, files: [] }] },
    cookie,
  );
  assert.equal(tooBig.status, 409);
  assert.deepEqual(((await tooBig.json()) as { names: string[] }).names, ["b"]);
  const shrink = await f.call(
    "/api/import",
    "POST",
    { skills: [{ name: "a", content: content("a", "x".repeat(60000)), version: 1, files: [] }] },
    cookie,
  );
  assert.equal(shrink.status, 200);
});

test("browser reader groups nested skills and reports secrets", async () => {
  const zip = await writeZip([
    { path: "SKILL.md", text: "password: hunter22" },
    { path: "readme.txt", text: "x" },
    { path: "sub/SKILL.md", text: "api_key=abc12345" },
    { path: "sub/a.txt", text: "x" },
  ]);
  const found = await readZipFile(new Blob([zip]));
  assert.deepEqual(
    found.map((f) => f.files.map((file) => file.path)),
    [["readme.txt"], ["a.txt"]],
  );
  assert.deepEqual(
    found.map((f) => f.secrets[0].kind),
    ["password", "key"],
  );
});

test("lines that look like a key or a password are flagged, placeholders are not", () => {
  const flagged = {
    "OPENAI_API_KEY=abc123def456": "key",
    '"client_secret": "abcdef"': "key",
    [`Use sk-${"a1".repeat(12)} here`]: "key",
    "-----BEGIN RSA PRIVATE KEY-----": "key",
    "DB_PASSWORD=hunter22": "password",
    "**Mot de passe :** Soleil2024": "password",
    "postgres://app:hunter22@db.example.test/app": "password",
  };
  for (const [line, kind] of Object.entries(flagged))
    assert.deepEqual(findSecrets(`first\n${line}`), [{ line: 2, kind }], line);
  for (const line of [
    "password: <your password>",
    "token=$TOKEN",
    'api_key = "your-key"',
    "password: ask the user",
    "max_tokens: 4096",
    "secret = process.env.SECRET1",
    "https://example.test/a:b@c",
  ])
    assert.deepEqual(findSecrets(line), [], line);
});

test("email addresses and phone numbers are flagged, look-alikes are not", () => {
  const flagged = {
    "Write to jane.doe+work@mail.acme-corp.io today": "email",
    "+33 6 12 34 56 78": "phone",
    "Call 06 12 34 56 78.": "phone",
    "tel: 06.12.34.56.78": "phone",
    "0612345678": "phone",
    "+33 (0)6 12 34 56 78": "phone",
    "(555) 123-4567": "phone",
    "+1 (555) 123-4567": "phone",
    "555-123-4567": "phone",
  };
  for (const [line, kind] of Object.entries(flagged))
    assert.deepEqual(findContacts(`first\r\n${line}`), [{ line: 2, kind }], line);
  assert.deepEqual(findContacts("a@acme.io or +33612345678"), [
    { line: 1, kind: "email" },
    { line: 1, kind: "phone" },
  ]);
  for (const line of [
    "jane@example.com, joe@mail.example.org, a@example.net",
    "a@corp.example, b@host.test, c@nowhere.invalid",
    "uses actions/checkout@v4 and react@19.2.0",
    "2026-12-28 and 28/12/2026",
    "2026-12-28T10:11:12.123456Z",
    "2026-12-28 10:11:12+01:00",
    "version 1.2.3, then 10.20.30.40",
    "€1,299.00 or $4.00 or 1 000 000 EUR",
    "0.123456789 and 3.141592653589",
    "lines 120-180, see L10-L20 and 100-200",
    "@@ -1,4 +1,5 @@",
    "+1234567 is too short, +12345678901234567 too long",
    "id 123456789012",
  ])
    assert.deepEqual(findContacts(line), [], line);
});

test("contacts are searched quickly in hostile texts", () => {
  const started = Date.now();
  for (const unit of ["a", "a.", "a@", "@a.", "a@a.a", "+1 ", "+", "0", "06 ", "555-", "(555) "])
    findContacts(unit.repeat(Math.ceil(65536 / unit.length)).slice(0, 65536));
  assert.ok(Date.now() - started < 1000, `${Date.now() - started} ms`);
});

test("invisible characters are written out, emoji are left alone", () => {
  assert.equal(
    visible("a\u202Eb\u200Bc\u00ADd\uFEFF\u2066\u{E0041}\u3164\u{E0100}\u{E01EF}"),
    "a[U+202E]b[U+200B]c[U+00AD]d[U+FEFF][U+2066][U+E0041][U+3164][U+E0100][U+E01EF]",
  );
  const plain = "👩\u200D💻 ❤\uFE0F می\u200Cخواهم\n\t<!-- x -->";
  assert.equal(visible(plain), plain);
});

test("hostile texts and file lists are read quickly", async () => {
  const started = Date.now();
  for (const text of [
    "---" + "\n".repeat(65000),
    "-eyJ".repeat(16000),
    "a.".repeat(32000),
    "password" + " ".repeat(65000),
    "token:".repeat(10000),
  ]) {
    findSecrets(text);
    assert.throws(() => parseSkill("a", text));
  }
  const deep = Array.from({ length: 4500 }, (_, i) => ({ path: `s${i % 450}/f${i}`, text: "" }));
  const skills = Array.from({ length: 450 }, (_, i) => ({ path: `s${i}/SKILL.md`, text: "x" }));
  const found = await readZipFile(new Blob([await writeZip([...deep, ...skills])]));
  assert.equal(found[7].files.length, 10);
  assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
});

test("a folder is read like a ZIP and one unreadable skill does not stop the others", async () => {
  const file = (path: string, body: BlobPart) =>
    Object.defineProperty(new File([body], "f"), "webkitRelativePath", { value: path });
  const found = await readFolder([
    file("skills/a/SKILL.md", "\ufeff" + content("a")),
    file("skills/a/scripts/run.sh", "x"),
    file("skills/a/.git/config", "x"),
    file("skills/b/SKILL.md", new Uint8Array([0xff, 0xfe, 0x00])),
    file("skills/c/SKILL.md", "x".repeat(65537)),
  ]);
  assert.deepEqual(
    found.map((f) => [f.text, f.problem, f.files.map((file) => file.path)]),
    [
      [content("a"), null, ["scripts/run.sh"]],
      [null, "Not a UTF-8 text.", []],
      [null, "Larger than 64 KB.", []],
    ],
  );
  await assert.rejects(readFolder([file("a/readme.md", "x")]), /No SKILL.md/);
});

test("export then import into an empty account gives identical texts", async (t) => {
  const f = await fixture(t),
    a = await f.account("from@example.test"),
    b = await f.account("to@example.test");
  const texts: Record<string, string> = {
    crlf: "---\r\nname: crlf\r\ndescription: test\r\n---\r\nBody\r\n",
    emoji: content("emoji", 'é 😀 \u2028 \\ "quoted" \t tab'),
    loose: "---\nname: loose\ndescription: Use when: writing\nlicense: MIT\n---\nno final newline",
  };
  for (const [name, text] of Object.entries(texts))
    assert.equal((await f.call(`/api/skills/${name}`, "PUT", { content: text }, a)).status, 200);
  const exported = async (cookie: string) => {
    const response = await f.call("/api/export", "GET", undefined, cookie);
    const disposition = response.headers.get("content-disposition");
    assert.ok(disposition);
    assert.match(disposition, /bagaj-skills-[\d-]+\.zip/);
    return readZipFile(await response.blob());
  };
  const found = await exported(a);
  assert.deepEqual(
    found.map((item) => item.path),
    ["crlf/SKILL.md", "emoji/SKILL.md", "loose/SKILL.md"],
  );
  const preview: { items: PreviewItem[] } = await (
    await f.call(
      "/api/import/preview",
      "POST",
      { skills: found.map((item) => ({ content: item.text, files: [] })) },
      b,
    )
  ).json();
  assert.ok(preview.items.every((item) => item.status === "new"));
  const saved = await f.call(
    "/api/import",
    "POST",
    {
      skills: found.map((item, i) => ({
        name: preview.items[i].name,
        content: item.text,
        version: 0,
        files: [],
      })),
    },
    b,
  );
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.deepEqual(
    (await exported(b)).map((item) => item.text),
    Object.values(texts),
  );
  // The same archive again: nothing to do.
  const again: { items: PreviewItem[] } = await (
    await f.call(
      "/api/import/preview",
      "POST",
      { skills: found.map((item) => ({ content: item.text, files: [] })) },
      b,
    )
  ).json();
  assert.ok(again.items.every((item) => item.status === "identical"));
  assert.equal((await f.call("/api/export", "GET")).status, 401);
});

test("GitHub loads only chosen subtree and names nearby files", async () => {
  const original = globalThis.fetch,
    calls: string[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.referrerPolicy, "no-referrer");
      if (url.startsWith("https://api.github.com/"))
        return Response.json({
          tree: [
            { type: "blob", mode: "100644", path: "chosen/SKILL.md", size: 12 },
            { type: "blob", mode: "100644", path: "chosen/readme.txt", size: 2 },
            { type: "blob", mode: "100644", path: "outside/SKILL.md", size: 2 },
            { type: "blob", mode: "120000", path: "chosen/link", size: 1 },
          ],
        });
      assert.match(url, /^https:\/\/raw\.githubusercontent\.com\//);
      return new Response("password: secret123");
    };
    const result = await readGitHub("https://github.com/owner/repo/tree/main/chosen");
    assert.equal(result.label, "owner/repo");
    assert.equal(result.found.length, 1);
    assert.deepEqual(
      result.found[0].files.map((file) => [file.path, file.problem]),
      [
        ["readme.txt", null],
        ["link", "Symbolic link."],
      ],
    );
    // The tree, the skill and its one file: nothing outside the folder, and no link.
    assert.deepEqual(
      calls.slice(1).map((url) => url.split("/main/")[1]),
      ["chosen/SKILL.md", "chosen/readme.txt"],
    );
    for (const address of [
      "owner/repo",
      "github.com/owner/repo.git",
      "https://github.com/owner/repo/tree/main",
      "https://github.com/owner/repo?tab=readme-ov-file#install",
    ])
      assert.equal((await readGitHub(address)).found.length, 2, address);
    for (const status of [403, 404]) {
      globalThis.fetch = async () => new Response(null, { status });
      await assert.rejects(readGitHub("a/b"), status === 403 ? /60 an hour/ : /private/);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("GitHub rejects untrusted input and unsafe redirects", async () => {
  for (const input of [
    "https://evil.com/a/b",
    "https://github.com.evil.com/a/b",
    "https://github.com@evil.com/a/b",
    "http://127.0.0.1",
    "a/../b",
  ])
    await assert.rejects(readGitHub(input), /public GitHub/);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      const r = Response.json({});
      Object.defineProperty(r, "url", { value: "https://evil.com/" });
      return r;
    };
    await assert.rejects(readGitHub("a/b"), /unsafe/);
  } finally {
    globalThis.fetch = original;
  }
});

test("import previews, saves, and exports without overwriting stale versions", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("import@example.test");
  const text = "---\nname: a\ndescription: test\n---\nhello";
  const preview = await f.call(
    "/api/import/preview",
    "POST",
    { skills: [{ content: text, files: [] }] },
    cookie,
  );
  assert.equal(preview.status, 200);
  assert.equal(((await preview.json()) as { items: PreviewItem[] }).items[0].status, "new");
  const saved = await f.call(
    "/api/import",
    "POST",
    { skills: [{ name: "a", content: text, version: 0, files: [] }] },
    cookie,
  );
  assert.deepEqual(await saved.json(), { created: 1, updated: 0 });
  const stale = await f.call(
    "/api/import",
    "POST",
    { skills: [{ name: "a", content: text + "!", version: 0, files: [] }] },
    cookie,
  );
  assert.equal(stale.status, 409);
  assert.deepEqual(((await stale.json()) as { names: string[] }).names, ["a"]);
  const exported = await f.call("/api/export", "GET", undefined, cookie);
  assert.equal(
    new TextDecoder().decode(
      await readZip(new Uint8Array(await exported.arrayBuffer()))[0].read(65536),
    ),
    text,
  );
});

test("ZIP preserves text and rejects unsafe paths", async () => {
  const text = "---\r\nname: a\r\ndescription: Use when: writing\r\n---\r\n😀";
  const zip = await writeZip([{ path: "a/SKILL.md", text }]);
  const entries = readZip(zip);
  assert.equal(new TextDecoder().decode(await entries[0].read(65536)), text);
  await assert.rejects(
    async () => readZip(await writeZip([{ path: "../x/SKILL.md", text }])),
    /unsafe path/i,
  );
  await assert.rejects(entries[0].read(1));
});

test("rename preserves other front matter and invalid text is refused", () => {
  const text = "---\r\nname: >\r\n  old\r\ndescription: test\r\n---\r\nbody";
  assert.equal(withName(text, "new"), "---\r\nname: new\r\ndescription: test\r\n---\r\nbody");
  assert.throws(() => parseSkill("a", "---\nname: a\ndescription: test\n---\n\0"), /text/);
});

test("the diff shows changed lines that look like a file header", () => {
  const diff = createTwoFilesPatch(
    "a",
    "a",
    "one\n-- old rule\n",
    "one\n++ new rule\n",
    "v1",
    "v2",
  );
  const html = renderToStaticMarkup(createElement(DiffView, { diff }));
  assert.match(html, /--- old rule/);
  assert.match(html, /\+\+\+ new rule/);
  assert.doesNotMatch(html, /v1|=====/);
});

const inFolder = (path: string, body: BlobPart) =>
  Object.defineProperty(new File([body], "f"), "webkitRelativePath", { value: path });

test("files are read once, attached to their skill and hashed", async () => {
  const found = await readFolder([
    inFolder("s/a/SKILL.md", content("a")),
    inFolder("s/a/scripts/run.sh", "echo ok\n"),
    inFolder("s/a/assets/logo.bin", new Uint8Array([0, 1, 2])),
    inFolder("s/a/sub/SKILL.md", content("sub")),
    inFolder("s/a/sub/tool", "#!/bin/sh\n"),
  ]);
  assert.deepEqual(
    found.map((skill) => skill.files.map((f) => [f.path, f.size, f.script, f.problem])),
    [
      [
        ["scripts/run.sh", 8, true, null],
        ["assets/logo.bin", 3, false, null],
      ],
      [["tool", 10, true, null]],
    ],
  );
  const [run] = found[0].files;
  assert.equal(run.digest, createHash("sha256").update("echo ok\n").digest("hex"));
  assert.equal(new TextDecoder().decode(await run.read()), "echo ok\n");
});

test("files that cannot be kept are listed with their reason and not read", async () => {
  const [skill] = await readFolder([
    inFolder("a/SKILL.md", content("a")),
    inFolder("a/big.bin", new Uint8Array(10 * 1024 * 1024 + 1)),
    inFolder("a/bad:name.txt", "x"),
    inFolder("a/Run.sh", "x"),
    inFolder("a/run.sh", "password: hunter22"),
  ]);
  assert.deepEqual(
    skill.files.map((f) => [f.path, f.problem, !!f.digest]),
    [
      ["big.bin", "Larger than 10 MB.", false],
      ["bad:name.txt", "The path contains a character that is not allowed.", false],
      ["Run.sh", null, true],
      ["run.sh", "Another file has the same name on a Mac or Windows.", false],
    ],
  );
  assert.deepEqual(skill.secrets, []);
  const many = await readFolder([
    inFolder("b/SKILL.md", content("b")),
    ...Array.from({ length: 512 }, (_, i) => inFolder(`b/${i}.txt`, "x")),
  ]);
  assert.equal(many[0].files.filter((f) => !f.problem).length, 511);
  assert.equal(many[0].files[511].problem, "A skill holds 512 files at most.");
});

test("secrets in a file carry its name, binaries are not searched", async () => {
  const [skill] = await readFolder([
    inFolder("a/SKILL.md", content("a", "api_key=abc12345")),
    inFolder("a/scripts/run.sh", "#!/bin/sh\nDB_PASSWORD=hunter22\n"),
    inFolder("a/data.bin", "\0\nDB_PASSWORD=hunter22"),
  ]);
  assert.deepEqual(skill.secrets, [
    { line: 5, kind: "key" },
    { line: 2, kind: "password", file: "scripts/run.sh" },
  ]);
});

test("scripts are recognised by name, then by their first bytes", () => {
  for (const path of ["run.sh", "a/B.PY", "x.tsx", "tool.exe", "Makefile", "a/package.json"])
    assert.equal(isScript(path), true, path);
  for (const path of ["notes.md", "data.json", "sh", "a.shx", "my-makefile.txt"])
    assert.equal(isScript(path), false, path);
  for (const start of ["#!/bin/sh", "\x7fELF\x02", "MZ\x90\x00"])
    assert.equal(isScript("bin/tool", new TextEncoder().encode(start)), true, start);
  for (const magic of ["cffaedfe", "cefaedfe", "feedface", "feedfacf", "cafebabe"])
    assert.equal(isScript("bin/tool", Buffer.from(magic, "hex")), true, magic);
  assert.equal(isScript("bin/tool", new TextEncoder().encode("# Title")), false);
  assert.equal(isScript("bin/tool", new Uint8Array()), false);
});
