import { DomainError, getSkill } from "./skills";

type Context = { projects: string[]; ais: string[] };
const empty: Context = { projects: [], ais: [] };
function names(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 30 ||
    value.some(
      (v) => typeof v !== "string" || !v.trim() || v.length > 100 || /[,\0\p{Surrogate}]/u.test(v),
    )
  )
    throw new DomainError(
      400,
      "invalid_request",
      "Use up to 30 non-empty names of at most 100 characters, without commas.",
    );
  return [...new Set(value.map((v: string) => v.trim()))];
}
function aiNames(value: unknown): string[] {
  const result = names(value);
  const canonical = ["Claude", "ChatGPT", "Codex", "Gemini", "Copilot", "Other"];
  if (result.some((name) => !canonical.some((ai) => ai.toLowerCase() === name.toLowerCase())))
    throw new DomainError(
      400,
      "invalid_request",
      "AI names must be Claude, ChatGPT, Codex, Gemini, Copilot, or Other.",
    );
  return [
    ...new Set(
      result.map(
        (name) => canonical.find((ai) => ai.toLowerCase() === name.toLowerCase()) as string,
      ),
    ),
  ];
}
export async function getContext(db: D1Database, userId: string, name: string): Promise<Context> {
  await getSkill(db, userId, name);
  const row = await db
    .prepare(
      "SELECT c.projects,c.ais FROM skill_contexts c JOIN skills s ON s.id=c.skillId WHERE s.userId=? AND s.name=?",
    )
    .bind(userId, name)
    .first<{ projects: string; ais: string }>();
  return row ? { projects: JSON.parse(row.projects), ais: JSON.parse(row.ais) } : empty;
}
export async function saveContext(
  db: D1Database,
  userId: string,
  name: string,
  projects: unknown,
  ais: unknown,
) {
  const context = { projects: names(projects), ais: aiNames(ais) };
  await getSkill(db, userId, name);
  await db
    .prepare(
      "INSERT INTO skill_contexts(skillId,projects,ais) SELECT id,?,? FROM skills WHERE userId=? AND name=? ON CONFLICT(skillId) DO UPDATE SET projects=excluded.projects,ais=excluded.ais",
    )
    .bind(JSON.stringify(context.projects), JSON.stringify(context.ais), userId, name)
    .run();
  return context;
}
export async function patchContext(
  db: D1Database,
  userId: string,
  name: string,
  projects?: string[],
  ais?: string[],
) {
  await getSkill(db, userId, name);
  const p = projects === undefined ? null : JSON.stringify(names(projects));
  const a = ais === undefined ? null : JSON.stringify(aiNames(ais));
  await db
    .prepare(
      "INSERT INTO skill_contexts(skillId,projects,ais) SELECT id,COALESCE(?, '[]'),COALESCE(?, '[]') FROM skills WHERE userId=? AND name=? ON CONFLICT(skillId) DO UPDATE SET projects=COALESCE(?,skill_contexts.projects),ais=COALESCE(?,skill_contexts.ais)",
    )
    .bind(p, a, userId, name, p, a)
    .run();
  return getContext(db, userId, name);
}
export async function filterSkills<T extends { name: string }>(
  db: D1Database,
  userId: string,
  ai: string,
  skills: T[],
  project?: string,
): Promise<T[]> {
  const rows = await db
    .prepare(
      "SELECT s.name,c.projects,c.ais FROM skill_contexts c JOIN skills s ON s.id=c.skillId WHERE s.userId=?",
    )
    .bind(userId)
    .all<{ name: string; projects: string; ais: string }>();
  const contexts = new Map(
    rows.results.map((r) => [
      r.name,
      { projects: JSON.parse(r.projects) as string[], ais: JSON.parse(r.ais) as string[] },
    ]),
  );
  // `owner/repo` and `repo` name the same project; two different owners do not.
  const has = (values: string[], current: string | undefined) =>
    !values.length ||
    (!!current &&
      values.some((value) => {
        const a = value.toLowerCase(),
          b = current.toLowerCase();
        return (
          a === b ||
          (!a.includes("/") && a === b.split("/").at(-1)) ||
          (!b.includes("/") && b === a.split("/").at(-1))
        );
      }));
  return skills.filter((s) => {
    const c = contexts.get(s.name);
    return !c || (has(c.projects, project) && has(c.ais, ai));
  });
}
