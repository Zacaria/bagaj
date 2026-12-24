import { createTwoFilesPatch } from "diff";
import { getUsage, planFor, PLANS, SETTINGS_PLAN_URL } from "./plans";

export class DomainError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const bad = (message: string): never => {
  throw new DomainError(400, "invalid_request", message);
};
export const missing = (): never => {
  throw new DomainError(404, "not_found", "Skill or version not found.");
};
interface Skill {
  id: string;
  userId: string;
  name: string;
  description: string;
  content: string;
  version: number;
  createdAt: number;
  updatedAt: number;
}
interface Version {
  version: number;
  content: string;
  source: string;
  note: string | null;
  createdAt: number;
}
const patch = (name: string, old: string, content: string, a: number, b: number) =>
  createTwoFilesPatch(`${name}/SKILL.md`, `${name}/SKILL.md`, old, content, `v${a}`, `v${b}`);
export function parseSkill(name: string, content: unknown) {
  if (typeof content !== "string") return bad("Content must be text.");
  if (new TextEncoder().encode(content).length > 65536)
    throw new DomainError(413, "too_large", "Skill content exceeds 64 KB.");
  if (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
    return bad("Invalid skill name.");
  const match = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return bad("Skill requires YAML front matter.");
  const get = (key: string) => {
    const values = [...match[1].matchAll(new RegExp(`^${key}:\\s*(.*?)\\s*$`, "gm"))];
    if (values.length !== 1) return "";
    let value = values[0][1].trim();
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        return "";
      }
    } else if (value.startsWith("'") && value.endsWith("'"))
      value = value.slice(1, -1).replace(/''/g, "'");
    else value = value.replace(/\s+#.*$/, "");
    return typeof value === "string" ? value : "";
  };
  if (get("name") !== name) return bad("Front matter name must match the skill name.");
  const description = get("description");
  if (!description.trim() || description.length > 1024)
    return bad(
      "Description must be 1 to 1024 characters, written on one line after 'description:'.",
    );
  return { name, description, content };
}
export async function listSkills(db: D1Database, userId: string) {
  return (
    await db
      .prepare(
        "SELECT s.name,s.description,s.version,s.updatedAt,i.updatedAt AS image FROM skills s LEFT JOIN skill_images i ON i.skillId=s.id WHERE s.userId=? ORDER BY s.updatedAt DESC",
      )
      .bind(userId)
      .all()
  ).results;
}
export async function getSkill(db: D1Database, userId: string, name: string, version?: number) {
  const skill = await db
    .prepare("SELECT * FROM skills WHERE userId=? AND name=?")
    .bind(userId, name)
    .first<Skill>();
  if (!skill) return missing();
  if (version !== undefined) {
    const v = await getVersion(db, userId, name, version);
    return {
      name,
      description: skill.description,
      content: v.content,
      version: v.version,
      updatedAt: v.createdAt,
    };
  }
  return {
    name: skill.name,
    description: skill.description,
    content: skill.content,
    version: skill.version,
    updatedAt: skill.updatedAt,
  };
}
export async function getState(db: D1Database, userId: string, name: string) {
  const row = await db
    .prepare(
      "SELECT s.content AS skillContent, t.content, t.previous, t.revision, t.updatedAt FROM skills s LEFT JOIN skill_states t ON t.skillId=s.id WHERE s.userId=? AND s.name=?",
    )
    .bind(userId, name)
    .first<{
      skillContent: string;
      content: string | null;
      previous: string | null;
      revision: number | null;
      updatedAt: number | null;
    }>();
  if (!row) return missing();
  return {
    enabled: /^##[ \t]+State[ \t]*\r?$/im.test(row.skillContent),
    content: row.content ?? "",
    previous: row.previous ?? "",
    revision: row.revision ?? 0,
    updatedAt: row.updatedAt ?? null,
  };
}
export async function saveState(
  db: D1Database,
  userId: string,
  name: string,
  content: unknown,
  revision: unknown,
) {
  if (typeof content !== "string") return bad("Content must be text.");
  if (new TextEncoder().encode(content).length > 8192)
    throw new DomainError(413, "too_large", "A state holds 8 KB at most.");
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
    return bad("Revision must be a non-negative integer.");
  const state = await getState(db, userId, name);
  if (state.content === content) return { state, changed: false };
  if (content && !state.enabled)
    return bad(
      'This skill keeps no state: its text has no "## State" section saying what to keep. Add one with save_skill first.',
    );
  const now = Date.now();
  const write =
    revision === 0
      ? db
          .prepare(
            "INSERT INTO skill_states(skillId,content,previous,revision,updatedAt) SELECT id,?,'',1,? FROM skills WHERE userId=? AND name=? ON CONFLICT(skillId) DO NOTHING",
          )
          .bind(content, now, userId, name)
      : db
          .prepare(
            "UPDATE skill_states SET previous=content,content=?,revision=revision+1,updatedAt=? WHERE revision=? AND skillId=(SELECT id FROM skills WHERE userId=? AND name=?)",
          )
          .bind(content, now, revision, userId, name);
  const result = await write.run();
  if (result.meta.changes !== 1) {
    const current = await getState(db, userId, name);
    throw new DomainError(
      409,
      "conflict",
      `The state changed since it was read (it is now at revision ${current.revision}). Nothing was saved: read it again, merge your change and save.`,
    );
  }
  return {
    state: {
      enabled: state.enabled,
      content,
      previous: state.content,
      revision: revision + 1,
      updatedAt: now,
    },
    changed: true,
  };
}
export async function saveSkill(
  db: D1Database,
  userId: string,
  name: string,
  content: unknown,
  source: "web" | "mcp",
  note?: unknown,
) {
  const parsed = parseSkill(name, content);
  if (note !== undefined && note !== null && typeof note !== "string")
    return bad("Note must be text.");
  for (let tries = 0; tries < 3; tries++) {
    const old = await db
      .prepare("SELECT * FROM skills WHERE userId=? AND name=?")
      .bind(userId, name)
      .first<Skill>();
    if (old && old.content === parsed.content)
      return {
        skill: await getSkill(db, userId, name),
        changed: false,
        version: old.version,
        diff: "",
      };
    const plan = await planFor(db, userId),
      // D1 cannot bind Infinity: the unlimited plan binds a bound no account reaches.
      limits = {
        skills: Math.min(PLANS[plan].skills, Number.MAX_SAFE_INTEGER),
        characters: Math.min(PLANS[plan].characters, Number.MAX_SAFE_INTEGER),
      },
      length = [...parsed.content].length;
    const now = Date.now(),
      id = old?.id ?? crypto.randomUUID(),
      next = (old?.version ?? 0) + 1;
    const update = old
      ? db
          .prepare(
            "UPDATE skills SET description=?,content=?,version=?,updatedAt=? WHERE id=? AND userId=? AND version=? AND ((SELECT COALESCE(SUM(length(content)),0) FROM skills WHERE userId=? AND id<>?) + ? <= ? OR ? <= length(content))",
          )
          .bind(
            parsed.description,
            parsed.content,
            next,
            now,
            id,
            userId,
            old.version,
            userId,
            id,
            length,
            limits.characters,
            length,
          )
      : db
          .prepare(
            "INSERT INTO skills(id,userId,name,description,content,version,createdAt,updatedAt) SELECT ?,?,?,?,?,1,?,? WHERE (SELECT COUNT(*) FROM skills WHERE userId=?) < ? AND (SELECT COALESCE(SUM(length(content)),0) FROM skills WHERE userId=?) + ? <= ? ON CONFLICT(userId,name) DO NOTHING",
          )
          .bind(
            id,
            userId,
            name,
            parsed.description,
            parsed.content,
            now,
            now,
            userId,
            limits.skills,
            userId,
            length,
            limits.characters,
          );
    const insert = db
      .prepare(
        "INSERT INTO skill_versions(skillId,version,content,source,note,createdAt) SELECT ?,?,?,?,?,? WHERE changes()=1",
      )
      .bind(id, next, parsed.content, source, note ?? null, now);
    const result = await db.batch([update, insert]);
    if (result[0].meta.changes === 1)
      return {
        skill: {
          name,
          description: parsed.description,
          content: parsed.content,
          version: next,
          updatedAt: now,
        },
        changed: true,
        version: next,
        diff: patch(name, old?.content ?? "", parsed.content, next - 1, next),
      };
    const current = await db
      .prepare("SELECT * FROM skills WHERE userId=? AND name=?")
      .bind(userId, name)
      .first<Skill>();
    // A changed target means the optimistic write lost a race, not necessarily a limit.
    if (
      (!old && current) ||
      (old && (!current || current.id !== old.id || current.version !== old.version))
    )
      continue;
    const usage = await getUsage(db, userId);
    const planName = plan === "free" ? "free" : source === "mcp" ? "current" : "Plus";
    const fmt = (n: number) => n.toLocaleString("en-US");
    if (!old && usage.skills >= limits.skills)
      throw new DomainError(
        409,
        "limit_reached",
        `${source === "mcp" ? `Your limit is ${fmt(limits.skills)} skills` : `Your ${planName} plan holds ${fmt(limits.skills)} skills`} and you already have ${fmt(usage.skills)}. Delete a skill to save a new one.${source === "web" && plan === "free" ? ` Or upgrade to Plus in Settings: ${SETTINGS_PLAN_URL}` : ""}`,
      );
    const total = usage.characters - (old ? [...old.content].length : 0) + length;
    if (total > limits.characters && (!old || length > [...old.content].length))
      throw new DomainError(
        409,
        "limit_reached",
        `This save would bring your skills to ${fmt(total)} characters; ${source === "mcp" ? `your limit is ${fmt(limits.characters)}` : `your ${planName} plan holds ${fmt(limits.characters)}`}. Shorten or delete a skill.${source === "web" && plan === "free" ? ` Or upgrade to Plus in Settings: ${SETTINGS_PLAN_URL}` : ""}`,
      );
  }
  throw new DomainError(409, "conflict", "The skill changed concurrently. Please retry.");
}
export async function deleteSkill(db: D1Database, userId: string, name: string) {
  const result = await db
    .prepare("DELETE FROM skills WHERE userId=? AND name=?")
    .bind(userId, name)
    .run();
  if (!result.meta.changes) return missing();
}
export async function listVersions(db: D1Database, userId: string, name: string) {
  await getSkill(db, userId, name);
  return (
    await db
      .prepare(
        "SELECT v.version,v.source,v.note,v.createdAt FROM skill_versions v JOIN skills s ON s.id=v.skillId WHERE s.userId=? AND s.name=? ORDER BY v.version DESC",
      )
      .bind(userId, name)
      .all()
  ).results;
}
export async function getVersion(db: D1Database, userId: string, name: string, version: number) {
  if (!Number.isSafeInteger(version) || version < 1) return missing();
  const query =
    "SELECT v.version,v.content,v.source,v.note,v.createdAt FROM skill_versions v JOIN skills s ON s.id=v.skillId WHERE s.userId=? AND s.name=? AND v.version=?";
  const current = await db.prepare(query).bind(userId, name, version).first<Version>();
  if (!current) return missing();
  const previous =
    version > 1
      ? await db
          .prepare(query)
          .bind(userId, name, version - 1)
          .first<Version>()
      : null;
  return {
    ...current,
    diff: patch(name, previous?.content ?? "", current.content, version - 1, version),
  };
}
export async function getCleanup(db: D1Database, userId: string) {
  const settings = await db
    .prepare("SELECT cleanupFrequency,cleanupDoneAt,cleanupOfferedAt FROM settings WHERE userId=?")
    .bind(userId)
    .first<{
      cleanupFrequency: string;
      cleanupDoneAt: number | null;
      cleanupOfferedAt: number | null;
    }>();
  const now = Date.now(),
    day = 86400000;
  if (
    settings?.cleanupFrequency === "off" ||
    (settings?.cleanupOfferedAt != null && now - settings.cleanupOfferedAt < 7 * day)
  )
    return { due: false as const };
  const oldest = await db
    .prepare("SELECT MIN(createdAt) oldest FROM skills WHERE userId=?")
    .bind(userId)
    .first<{ oldest: number | null }>();
  if (oldest?.oldest == null) return { due: false as const };
  const rows = await db
    .prepare(
      "SELECT s.name,COUNT(*) corrections FROM skills s JOIN skill_versions v ON v.skillId=s.id WHERE s.userId=? AND v.version>1 AND (? IS NULL OR v.createdAt>?) GROUP BY s.id,s.name ORDER BY corrections DESC,s.name ASC",
    )
    .bind(userId, settings?.cleanupDoneAt ?? null, settings?.cleanupDoneAt ?? null)
    .all<{ name: string; corrections: number }>();
  const corrections = rows.results.reduce((sum, row) => sum + row.corrections, 0);
  const period = settings?.cleanupFrequency === "weekly" ? 7 : 30;
  if (corrections < 10 && now - (settings?.cleanupDoneAt ?? oldest.oldest) < period * day)
    return { due: false as const };
  return { due: true as const, corrections, mostChanged: rows.results.slice(0, 3) };
}
export async function recordCleanup(db: D1Database, userId: string, step: "offer" | "done") {
  const column = step === "offer" ? "cleanupOfferedAt" : "cleanupDoneAt";
  await db
    .prepare(
      `INSERT INTO settings(userId,${column}) VALUES(?,?) ON CONFLICT(userId) DO UPDATE SET ${column}=excluded.${column}`,
    )
    .bind(userId, Date.now())
    .run();
}
export async function getSettings(db: D1Database, userId: string) {
  const row = await db
    .prepare("SELECT updateMode,excerpts,cleanupFrequency FROM settings WHERE userId=?")
    .bind(userId)
    .first<{ updateMode: string; excerpts: number; cleanupFrequency: string }>();
  return {
    updateMode: row?.updateMode ?? "auto",
    excerpts: Boolean(row?.excerpts),
    cleanupFrequency: row?.cleanupFrequency ?? "monthly",
  };
}
export async function updateSettings(
  db: D1Database,
  userId: string,
  data: Record<string, unknown>,
) {
  if (data.updateMode !== undefined && data.updateMode !== "auto" && data.updateMode !== "confirm")
    return bad("Invalid update mode.");
  if (data.excerpts !== undefined && typeof data.excerpts !== "boolean")
    return bad("Excerpts must be a boolean.");
  if (
    data.cleanupFrequency !== undefined &&
    !["off", "weekly", "monthly"].includes(data.cleanupFrequency as string)
  )
    return bad("Invalid clean-up frequency.");
  const old = await getSettings(db, userId),
    mode = data.updateMode ?? old.updateMode,
    excerpts = data.excerpts ?? old.excerpts,
    frequency = data.cleanupFrequency ?? old.cleanupFrequency;
  await db
    .prepare(
      "INSERT INTO settings(userId,updateMode,excerpts,cleanupFrequency) VALUES(?,?,?,?) ON CONFLICT(userId) DO UPDATE SET updateMode=excluded.updateMode,excerpts=excluded.excerpts,cleanupFrequency=excluded.cleanupFrequency",
    )
    .bind(userId, mode, excerpts ? 1 : 0, frequency)
    .run();
  return getSettings(db, userId);
}
