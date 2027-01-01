import type { Env } from "./index";
import { FRONT_MATTER, frontValue } from "./frontmatter";
import { CURRENT, DomainError, parseSkill } from "./skills";
import { dropUnusedFiles, fileChanges, folderZip, parseFiles, type SkillFile } from "./files";
import { planFor, PLANS, SETTINGS_PLAN_URL } from "./plans";
import { MAX_SKILL_BYTES, MAX_SKILLS, MAX_TEXT_BYTES } from "./import-limits";
import { MAX_FILES } from "./zip";

const encoder = new TextEncoder();
const invalid = (message: string): never => {
  throw new DomainError(400, "invalid_request", message);
};
const tooLarge = (): never => {
  throw new DomainError(413, "too_large", "An import holds 500 skills and 5 MB of text at most.");
};
type Row = {
  id: string;
  name: string;
  version: number;
  content: string;
  length: number;
  updatedAt: number;
  files: SkillFile[];
};
const codePoints = (text: string) => [...text].length;
const list = (names: string[]) =>
  names.slice(0, 20).join(", ") + (names.length > 20 ? ` and ${names.length - 20} more` : "");
async function rows(db: D1Database, userId: string): Promise<Row[]> {
  return (
    await db
      .prepare(`${CURRENT} WHERE s.userId=? ORDER BY s.name`)
      .bind(userId)
      .all<Omit<Row, "length" | "files"> & { files: string }>()
  ).results.map((row) => ({
    ...row,
    length: codePoints(row.content),
    files: JSON.parse(row.files) as SkillFile[],
  }));
}
function textsCheck(texts: unknown): asserts texts is string[] {
  if (!Array.isArray(texts) || texts.some((x) => typeof x !== "string"))
    return invalid("Expected a list of texts.");
  if (
    texts.length > MAX_SKILLS ||
    texts.reduce((n, text) => n + encoder.encode(text).length, 0) > MAX_TEXT_BYTES
  )
    tooLarge();
}
export async function previewImport(db: D1Database, userId: string, skills: unknown) {
  if (!Array.isArray(skills)) return invalid("Expected a list of skills.");
  const texts: unknown = skills.map((skill) => skill?.content);
  textsCheck(texts);
  const existing = new Map((await rows(db, userId)).map((row) => [row.name, row]));
  const names = texts.map((text) => frontValue(text.match(FRONT_MATTER)?.[1] ?? "", "name"));
  const reserved = new Set([...existing.keys(), ...names]),
    seen = new Map<string, Set<string>>(),
    // One import can hold the same text twice with other files.
    whole = (text: string, files: unknown) => JSON.stringify([text, files]);
  const items = texts.map((text, i) => {
    const name = names[i];
    const item: {
      name: string | null;
      description: string | null;
      status: string;
      version: number | null;
      suggestion: string | null;
      reason: string | null;
    } = {
      name: name || null,
      description: null,
      status: "invalid",
      version: null,
      suggestion: null,
      reason: null,
    };
    let files: ReturnType<typeof parseFiles>;
    try {
      if (!name) return { ...item, reason: "No name in the front matter." };
      if (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
        return {
          ...item,
          reason: "The name must use lowercase letters, numbers and single hyphens.",
        };
      item.description = parseSkill(name, text).description;
      files = parseFiles(skills[i].files);
    } catch (e) {
      item.reason = e instanceof Error ? e.message : "Invalid skill.";
      return item;
    }
    const previous = seen.get(name),
      old = existing.get(name),
      same = old?.content === text && !fileChanges(old.files, files).length,
      repeated = previous?.has(whole(text, files));
    if (previous !== undefined) {
      item.status = repeated || same ? "identical" : "conflict";
      item.reason = repeated
        ? "Identical to an earlier item in this import."
        : same
          ? "Identical to your existing skill."
          : "An earlier item in this import has the same name.";
    } else if (old) {
      item.status = same ? "identical" : "conflict";
      item.reason = same
        ? "Identical to your existing skill."
        : "A skill with this name already exists.";
      if (item.status === "conflict") item.version = old.version;
    } else item.status = "new";
    seen.set(name, (previous ?? new Set()).add(whole(text, files)));
    if (item.status === "conflict") {
      for (let n = 2; ; n++) {
        const suffix = `-${n}`,
          base = name.slice(0, 64 - suffix.length).replace(/-+$/, ""),
          suggestion = base + suffix;
        if (!reserved.has(suggestion)) {
          item.suggestion = suggestion;
          reserved.add(suggestion);
          break;
        }
      }
    }
    return item;
  });
  return { items };
}
export async function importSkills(
  env: Pick<Env, "DB" | "SELF_HOSTED">,
  userId: string,
  skills: unknown,
  note: unknown,
  /** An AI saves the folder of one skill, which must still be the one it was allowed to change. */
  ai?: { skillId: string },
) {
  const nothing = ai ? "Nothing was saved." : "Nothing was imported.";
  if (!Array.isArray(skills) || !skills.length) return invalid("Provide at least one skill.");
  if (skills.length > MAX_SKILLS) return tooLarge();
  if (note !== undefined && (typeof note !== "string" || note.length > 200))
    return invalid("Note must be text of at most 200 characters.");
  const parsed = skills.map((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.name !== "string" ||
      typeof item.content !== "string" ||
      !Number.isSafeInteger(item.version) ||
      item.version < 0
    )
      return invalid("Each skill needs a name, content and a non-negative version.");
    try {
      return {
        ...parseSkill(item.name, item.content),
        version: item.version as number,
        files: parseFiles(item.files),
      };
    } catch (e) {
      if (e instanceof DomainError)
        throw new DomainError(e.status, e.code, `${item.name}: ${e.message}`);
      throw e;
    }
  });
  textsCheck(parsed.map((item) => item.content));
  const digests = [...new Set(parsed.flatMap((item) => item.files.map((f) => f.digest)))];
  if (digests.length > MAX_FILES)
    throw new DomainError(413, "too_large", "An import holds 5,000 files at most.");
  const wanted = JSON.stringify(digests);
  const duplicates = parsed
    .map((item) => item.name)
    .filter((name, i, all) => all.indexOf(name) !== i);
  if (duplicates.length)
    throw new DomainError(400, "invalid_request", "Duplicate skill names.", [
      ...new Set(duplicates),
    ]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const old = await rows(env.DB, userId),
      byName = new Map(old.map((row) => [row.name, row]));
    const conflicts = parsed
      .filter((item) => {
        const row = byName.get(item.name);
        return (row?.version ?? 0) !== item.version || (ai && row?.id !== ai.skillId);
      })
      .map((item) => item.name);
    if (conflicts.length)
      throw new DomainError(
        409,
        "conflict",
        ai
          ? `${nothing} ${list(conflicts)} changed in Bagaj meanwhile. Get it again with get_skill_files, make your change in that copy, then call save_skill_files.`
          : `${nothing} These names are already taken or changed since the preview: ${list(conflicts)}.`,
        conflicts,
      );
    const stored = new Map(
      (
        await env.DB.prepare(
          "SELECT digest,size,run FROM files WHERE userId=? AND digest IN (SELECT value FROM json_each(?))",
        )
          .bind(userId, wanted)
          .all<{ digest: string; size: number; run: number }>()
      ).results.map((row) => [row.digest, row]),
    );
    const unsent = parsed.filter((item) => item.files.some((f) => !stored.has(f.digest)));
    if (unsent.length)
      throw new DomainError(
        409,
        "missing_files",
        `${nothing} Some files did not arrive: ${list(unsent.map((item) => item.name))}. ${ai ? "Try again with a new link." : "Import again to send them."}`,
        unsent.map((item) => item.name),
      );
    const complete = parsed.map((item) => ({
      ...item,
      files: item.files.map(({ path, digest }): SkillFile => {
        const { size, run } = stored.get(digest) as NonNullable<ReturnType<typeof stored.get>>;
        return { path, digest, size, ...(run ? { run: true } : {}) };
      }),
    }));
    for (const { name, content, files } of complete)
      if (files.reduce((n, f) => n + f.size, encoder.encode(content).length) > MAX_SKILL_BYTES)
        throw new DomainError(413, "too_large", `${name}: a skill holds 16 MB at most.`, [name]);
    const changes = complete.filter((item) => {
      const before = byName.get(item.name);
      return before?.content !== item.content || fileChanges(before.files, item.files).length > 0;
    });
    const plan = await planFor(env, userId),
      limits = PLANS[plan];
    const usage = old.reduce((n, row) => n + row.length, 0);
    let total = usage,
      count = old.length;
    for (const item of changes) {
      const before = byName.get(item.name);
      if (before) total += Math.min(0, codePoints(item.content) - before.length);
    }
    const rejected: string[] = [];
    for (const item of changes) {
      const before = byName.get(item.name),
        growth = codePoints(item.content) - (before?.length ?? 0);
      if (
        (!before && count + 1 > limits.skills) ||
        (growth > 0 && total + growth > limits.characters)
      )
        rejected.push(item.name);
      else {
        if (!before) count++;
        if (growth > 0) total += growth;
      }
    }
    if (rejected.length) {
      const f = (n: number) => n.toLocaleString("en-US");
      throw new DomainError(
        409,
        "limit_reached",
        `${nothing} Your ${ai ? "limit is" : `${plan} plan holds`} ${f(limits.skills)} skills and ${f(limits.characters)} characters, and you use ${f(old.length)} and ${f(usage)}. ${rejected.length === 1 ? "This skill does" : `These ${f(rejected.length)} skills do`} not fit: ${list(rejected)}. ${ai ? "Shorten it" : `Leave ${rejected.length === 1 ? "it" : "them"} out`} or delete a skill.${plan === "free" && !ai ? ` Or upgrade to Plus in Settings: ${SETTINGS_PLAN_URL}` : ""}`,
        rejected,
      );
    }
    if (!changes.length) return { created: 0, updated: 0 };
    const now = Date.now(),
      records = changes.map((item) => ({
        ...item,
        files: JSON.stringify(item.files),
        id: byName.get(item.name)?.id ?? crypto.randomUUID(),
        version: item.version + 1,
      }));
    const fingerprint = [
      old.length,
      old.reduce((n, r) => n + r.version, 0),
      usage,
      old.reduce((n, r) => Math.max(n, r.updatedAt), 0),
    ];
    // The first two statements fail, and undo the whole batch, when the account changed since it was read.
    const statements = [
      env.DB.prepare(
        "SELECT json(CASE WHEN COUNT(*)=? AND COALESCE(SUM(version),0)=? AND COALESCE(SUM(length(content)),0)=? AND COALESCE(MAX(updatedAt),0)=? THEN '1' ELSE 'stale' END) FROM skills WHERE userId=?",
      ).bind(...fingerprint, userId),
      env.DB.prepare(
        "SELECT json(CASE WHEN COUNT(*)=? THEN '1' ELSE 'stale' END) FROM files WHERE userId=? AND digest IN (SELECT value FROM json_each(?))",
      ).bind(digests.length, userId, wanted),
    ];
    // D1 binds 2 MB at most per value.
    const chunks: (typeof records)[] = [];
    let bytes = Infinity;
    for (const record of records) {
      const size = encoder.encode(JSON.stringify(record)).length + 1;
      if (bytes + size > 1_000_000) {
        chunks.push([]);
        bytes = 0;
      }
      (chunks.at(-1) as (typeof chunks)[number]).push(record);
      bytes += size;
    }
    for (const group of chunks) {
      const json = JSON.stringify(group);
      statements.push(
        env.DB.prepare(
          "INSERT INTO skills(id,userId,name,description,content,version,createdAt,updatedAt) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.name'),json_extract(value,'$.description'),json_extract(value,'$.content'),json_extract(value,'$.version'),?,? FROM json_each(?) WHERE true ON CONFLICT(userId,name) DO UPDATE SET description=excluded.description,content=excluded.content,version=excluded.version,updatedAt=excluded.updatedAt",
        ).bind(userId, now, now, json),
      );
      statements.push(
        env.DB.prepare(
          "INSERT INTO skill_versions(skillId,version,content,files,source,note,createdAt) SELECT s.id,s.version,s.content,json_extract(j.value,'$.files'),?,?,? FROM skills s JOIN json_each(?) j ON s.name=json_extract(j.value,'$.name') WHERE s.userId=?",
        ).bind(ai ? "mcp" : "web", note ?? null, now, json, userId),
      );
    }
    statements.push(dropUnusedFiles(env.DB, userId));
    try {
      await env.DB.batch(statements);
      return {
        created: changes.filter((item) => !byName.has(item.name)).length,
        updated: changes.filter((item) => byName.has(item.name)).length,
      };
    } catch (e) {
      if (!/malformed JSON|UNIQUE constraint/i.test(String(e))) throw e;
    }
  }
  throw new DomainError(409, "conflict", `The account changed meanwhile. ${nothing} Please retry.`);
}
export async function exportSkills(db: D1Database, userId: string) {
  return folderZip(db, userId, await rows(db, userId));
}
