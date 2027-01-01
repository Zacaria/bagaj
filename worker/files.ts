import { Buffer } from "node:buffer";
import type { Env } from "./index";
import { MAX_FILE, MAX_SKILL_FILES } from "./import-limits";
import { filePathProblem, pathCollisions, runnable } from "./file-paths";
import { planFor, PLANS, SETTINGS_PLAN_URL } from "./plans";
import { DomainError, getSkill, missing } from "./skills";
import { zipStream } from "./zip";

/** `run`: its first bytes say that a computer can run it, whatever its name. */
export type SkillFile = { path: string; digest: string; size: number; run?: true };
// D1 holds 2 MB at most per value. A multiple of 3, so the base64 parts have no padding inside.
const PART = 999_999;
// D1 stops at 10 GB, and the skills are in the same database.
const FULL = 8 * 1024 ** 3;
const UNUSED =
  "NOT IN (SELECT json_extract(j.value,'$.digest') FROM skills s JOIN skill_versions v ON v.skillId=s.id JOIN json_each(v.files) j WHERE s.userId=?)";

export const dropUnusedFiles = (db: D1Database, userId: string, before = Number.MAX_SAFE_INTEGER) =>
  db
    .prepare(`DELETE FROM files WHERE userId=? AND createdAt<? AND digest ${UNUSED}`)
    .bind(userId, before, userId);

/** The files a client says a skill has. Sizes are never read from the client. */
export function parseFiles(value: unknown): { path: string; digest: string }[] {
  if (
    !Array.isArray(value) ||
    value.some((f) => typeof f?.path !== "string" || !/^[0-9a-f]{64}$/.test(f.digest))
  )
    throw new DomainError(400, "invalid_request", "Each file needs a path and a SHA-256 digest.");
  if (value.length > MAX_SKILL_FILES)
    throw new DomainError(413, "too_large", "A skill holds 512 files at most.");
  const taken = pathCollisions();
  for (const { path } of value) {
    const problem =
      filePathProblem(path) ??
      (taken(path) ? "Another file has the same name on a Mac or Windows." : null);
    if (problem) throw new DomainError(400, "invalid_request", `${path.slice(0, 100)}: ${problem}`);
  }
  return value
    .map(({ path, digest }) => ({ path, digest: String(digest) }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

type Named = { path: string; digest: string };
export function fileChanges(before: Named[], after: Named[]) {
  const old = new Map(before.map((f) => [f.path, f.digest])),
    next = new Map(after.map((f) => [f.path, f.digest]));
  return [...new Set([...old.keys(), ...next.keys()])].sort().flatMap((path) =>
    old.get(path) === next.get(path)
      ? []
      : {
          path,
          change: !old.has(path) ? "added" : !next.has(path) ? "removed" : ("changed" as const),
        },
  );
}

export const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");

/** Keeps the files of one skill, or the only one a browser sends. Those the account has already cost nothing. */
export async function saveFiles(
  env: Pick<Env, "DB" | "SELF_HOSTED">,
  userId: string,
  contents: Uint8Array<ArrayBuffer>[],
  source: "web" | "mcp",
) {
  if (contents.some((bytes) => bytes.length > MAX_FILE))
    throw new DomainError(413, "too_large", "A file must be 10 MB or smaller.");
  const db = env.DB,
    saved: { digest: string; size: number }[] = [],
    unsaved = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const bytes of contents) {
    const digest = await sha256(bytes);
    saved.push({ digest, size: bytes.length });
    unsaved.set(digest, bytes);
  }
  const stored = async (digests: string[]) => {
    const { results, meta } = await db
      .prepare(
        "SELECT digest FROM files WHERE userId=? AND digest IN (SELECT value FROM json_each(?))",
      )
      .bind(userId, JSON.stringify(digests))
      .all<{ digest: string }>();
    return { digests: results.map((row) => row.digest), size: meta.size_after };
  };
  const known = await stored([...unsaved.keys()]);
  for (const digest of known.digests) unsaved.delete(digest);
  if (!unsaved.size) return saved;
  if (known.size > FULL)
    throw new DomainError(
      507,
      "storage_full",
      "Bagaj cannot store new files for now. Your skills still work.",
    );
  const plan = await planFor(env, userId),
    // D1 cannot bind Infinity.
    limit = Math.min(PLANS[plan].files, Number.MAX_SAFE_INTEGER);
  // One transaction carries as much as the largest file; D1 counts the queries of a request, so small files share theirs.
  const groups: [string, Uint8Array<ArrayBuffer>][][] = [];
  let room = 0;
  for (const file of unsaved) {
    if (file[1].length > room || !groups.length) {
      groups.push([]);
      room = MAX_FILE;
    }
    (groups.at(-1) as (typeof groups)[number]).push(file);
    room -= file[1].length;
  }
  for (const group of groups) if (!(await saveGroup(group))) return refuse();
  return saved;

  async function saveGroup(group: [string, Uint8Array<ArrayBuffer>][]) {
    const total = group.reduce((n, [, bytes]) => n + bytes.length, 0),
      rows = group.map(([digest, bytes]) => ({
        digest,
        size: bytes.length,
        run: runnable(bytes) ? 1 : 0,
      })),
      parts: { digest: string; part: number; data: string }[][] = [];
    let left = 0;
    for (const [digest, bytes] of group)
      for (let part = 0; part === 0 || part * PART < bytes.length; part++) {
        const data = bytes.subarray(part * PART, (part + 1) * PART);
        if (data.length > left || !parts.length) {
          parts.push([]);
          left = PART;
        }
        (parts.at(-1) as (typeof parts)[number]).push({
          digest,
          part,
          data: Buffer.from(data).toString("base64"),
        });
        left -= data.length;
      }
    const statements = [
      db
        .prepare(
          "INSERT INTO files(userId,digest,size,run,createdAt) SELECT ?,json_extract(value,'$.digest'),json_extract(value,'$.size'),json_extract(value,'$.run'),? FROM json_each(?) WHERE (SELECT COALESCE(SUM(size),0) FROM files WHERE userId=?)+?<=? ON CONFLICT DO NOTHING",
        )
        .bind(userId, Date.now(), JSON.stringify(rows), userId, total, limit),
      // CROSS JOIN keeps this order: SQLite would otherwise read the megabyte sent once per file of the account.
      ...parts.map((some) =>
        db
          .prepare(
            "INSERT INTO file_parts(userId,digest,part,data) SELECT f.userId,f.digest,json_extract(j.value,'$.part'),json_extract(j.value,'$.data') FROM json_each(?) j CROSS JOIN files f ON f.userId=? AND f.digest=json_extract(j.value,'$.digest') WHERE true ON CONFLICT DO NOTHING",
          )
          .bind(JSON.stringify(some), userId),
      ),
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      await db.batch(statements);
      if ((await stored(group.map(([digest]) => digest))).digests.length === group.length)
        return true;
      // Files sent for an import that never finished.
      await dropUnusedFiles(db, userId, Date.now() - 3_600_000).run();
    }
    return false;
  }
  async function refuse(): Promise<never> {
    // Nothing of this import will be saved: free what it already sent, so that a smaller one fits.
    await dropUnusedFiles(db, userId).run();
    const used = await db
      .prepare("SELECT COALESCE(SUM(size),0) AS size FROM files WHERE userId=?")
      .bind(userId)
      .first<{ size: number }>();
    const mb = (n: number) => (n / 1048576).toFixed(1).replace(/\.0$/, "");
    throw new DomainError(
      409,
      "limit_reached",
      source === "mcp"
        ? `Nothing was saved. Your limit is ${mb(limit)} MB of files. You use ${mb((used as { size: number }).size)} MB, and this folder does not fit in what is left. Files of earlier versions count. Take a file out of the folder or delete a skill.`
        : `Nothing was imported. Your ${plan} plan holds ${mb(limit)} MB of files. You use ${mb((used as { size: number }).size)} MB, and this import does not fit in what is left. Files of earlier versions count. Leave a skill out or delete one.${plan === "free" ? ` Or upgrade to Plus in Settings: ${SETTINGS_PLAN_URL}` : ""}`,
    );
  }
}

/** Reads the parts by groups, so that a large file never comes in one answer of the database. */
export async function readFile(db: D1Database, userId: string, file: SkillFile) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let part = 0; part === 0 || part * PART < file.size; part += 3)
    for (const { data } of (
      await db
        .prepare(
          "SELECT data FROM file_parts WHERE userId=? AND digest=? AND part>=? AND part<? ORDER BY part",
        )
        .bind(userId, file.digest, part, part + 3)
        .all<{ data: string }>()
    ).results) {
      const bytes = Buffer.from(data, "base64");
      parts.push(bytes);
      size += bytes.length;
    }
  if (!parts.length || size !== file.size) return missing();
  return new Uint8Array(Buffer.concat(parts));
}

type Folder = { name: string; content: string; files: SkillFile[] };
/** Every file of these skills, small files read together. */
async function* folderEntries(db: D1Database, userId: string, skills: Folder[]) {
  for (const { name, content, files } of skills) {
    yield { path: `${name}/SKILL.md`, bytes: new TextEncoder().encode(content) };
    for (let i = 0; i < files.length;) {
      const group: SkillFile[] = [];
      let size = 0;
      while (i < files.length && files[i].size <= PART && size + files[i].size <= 4 * PART) {
        size += files[i].size;
        group.push(files[i++]);
      }
      if (!group.length) {
        const file = files[i++];
        yield { path: `${name}/${file.path}`, bytes: await readFile(db, userId, file) };
        continue;
      }
      const found = new Map(
        (
          await db
            .prepare(
              "SELECT digest,data FROM file_parts WHERE userId=? AND part=0 AND digest IN (SELECT value FROM json_each(?))",
            )
            .bind(userId, JSON.stringify(group.map((f) => f.digest)))
            .all<{ digest: string; data: string }>()
        ).results.map((row) => [row.digest, row.data]),
      );
      for (const file of group) {
        const data = found.get(file.digest);
        if (data === undefined) return missing();
        yield {
          path: `${name}/${file.path}`,
          bytes: new Uint8Array(Buffer.from(data, "base64")),
        };
      }
    }
  }
}
export const folderZip = (db: D1Database, userId: string, skills: Folder[]) =>
  zipStream(folderEntries(db, userId, skills));

const signingKey = (env: Pick<Env, "AUTH_SECRET">) =>
  crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
const signed = (payload: string) => new TextEncoder().encode("download:" + payload);

/** A link an AI can open without the user's session, for one version of one skill, for 10 minutes. */
export async function downloadLink(
  env: Pick<Env, "AUTH_SECRET" | "APP_ORIGIN">,
  userId: string,
  name: string,
  version: number,
) {
  const expiresAt = Date.now() + 600_000,
    payload = Buffer.from(JSON.stringify([userId, name, version, expiresAt])).toString("base64url"),
    mac = await crypto.subtle.sign("HMAC", await signingKey(env), signed(payload));
  return {
    zip: `${env.APP_ORIGIN}/api/download/${payload}.${Buffer.from(mac).toString("base64url")}`,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}
export async function openDownload(env: Pick<Env, "AUTH_SECRET" | "DB">, token: string) {
  const [, payload, mac] = /^([\w-]{1,1000})\.([\w-]{43})$/.exec(token) ?? [];
  if (
    !payload ||
    !(await crypto.subtle.verify(
      "HMAC",
      await signingKey(env),
      Buffer.from(mac, "base64url"),
      signed(payload),
    ))
  )
    return missing();
  const [userId, name, version, expiresAt] = JSON.parse(
    Buffer.from(payload, "base64url").toString(),
  ) as [string, string, number, number];
  if (Date.now() > expiresAt) return missing();
  return { name, zip: folderZip(env.DB, userId, [await getSkill(env.DB, userId, name, version)]) };
}
