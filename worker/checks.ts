import { DomainError, getSkill, missing } from "./skills";

type Result = "helps" | "no_difference" | "worse";
type Row = { version: number | null; skillIsA: number | null; result: Result | null };
const gone = () =>
  new DomainError(
    404,
    "not_found",
    "This check does not exist or was replaced by a newer one. Start again with step `start`, in a new conversation.",
  );
const answered = () => new DomainError(409, "conflict", "This check already has its answer.");

export function standing(
  version: number,
  results: readonly Result[],
): {
  version: number;
  status: Result | "not_checked";
  checks: number;
  helps: number;
  noDifference: number;
  worse: number;
} {
  const checks = results.length,
    helps = results.filter((r) => r === "helps").length,
    noDifference = results.filter((r) => r === "no_difference").length,
    worse = results.filter((r) => r === "worse").length;
  return {
    version,
    status: !checks
      ? "not_checked"
      : helps * 2 > checks
        ? "helps"
        : worse * 2 > checks
          ? "worse"
          : "no_difference",
    checks,
    helps,
    noDifference,
    worse,
  };
}

async function rowFor(db: D1Database, userId: string, name: string, id: string) {
  await getSkill(db, userId, name);
  const row = await db
    .prepare(
      "SELECT c.version,c.skillIsA,c.result FROM skill_checks c JOIN skills s ON s.id=c.skillId WHERE s.userId=? AND s.name=? AND c.id=?",
    )
    .bind(userId, name, id)
    .first<Row>();
  if (!row) throw gone();
  if (row.result !== null) throw answered();
  return row;
}

export async function startCheck(db: D1Database, userId: string, name: string, tool: string) {
  const id = crypto.randomUUID();
  const [, inserted] = await db.batch([
    db
      .prepare(
        "DELETE FROM skill_checks WHERE result IS NULL AND skillId=(SELECT id FROM skills WHERE userId=? AND name=?)",
      )
      .bind(userId, name),
    db
      .prepare(
        "INSERT INTO skill_checks(id,skillId,tool,createdAt) SELECT ?,id,?,? FROM skills WHERE userId=? AND name=?",
      )
      .bind(id, tool, Date.now(), userId, name),
  ]);
  if (inserted.meta.changes !== 1) return missing();
  return id;
}

export async function readCheck(db: D1Database, userId: string, name: string, id: string) {
  await rowFor(db, userId, name, id);
  const bit = crypto.getRandomValues(new Uint8Array(1))[0] & 1;
  await db
    .prepare(
      "UPDATE skill_checks SET version=(SELECT version FROM skills WHERE id=skill_checks.skillId AND userId=? AND name=?),skillIsA=? WHERE id=? AND version IS NULL AND result IS NULL AND skillId=(SELECT id FROM skills WHERE userId=? AND name=?)",
    )
    .bind(userId, name, bit, id, userId, name)
    .run();
  const row = await rowFor(db, userId, name, id);
  return {
    skill: await getSkill(db, userId, name, row.version as number),
    skillIs: row.skillIsA ? ("A" as const) : ("B" as const),
  };
}

export async function recordVerdict(
  db: D1Database,
  userId: string,
  name: string,
  id: string,
  choice: "A" | "B" | "no_difference",
) {
  const row = await rowFor(db, userId, name, id);
  if (row.version === null)
    throw new DomainError(
      409,
      "conflict",
      "Read the skill with step `read` and show both results before recording an answer.",
    );
  const skillIs = row.skillIsA ? "A" : "B";
  const result: Result =
    choice === "no_difference" ? "no_difference" : choice === skillIs ? "helps" : "worse";
  const updated = await db
    .prepare(
      "UPDATE skill_checks SET result=?,checkedAt=? WHERE id=? AND result IS NULL AND skillId=(SELECT id FROM skills WHERE userId=? AND name=?)",
    )
    .bind(result, Date.now(), id, userId, name)
    .run();
  if (updated.meta.changes !== 1) throw answered();
  const checks = await getChecks(db, userId, name);
  return {
    result,
    skillIs,
    version: row.version,
    standing: standing(
      row.version,
      checks.checks.filter((c) => c.version === row.version).map((c) => c.result),
    ),
  };
}

export async function getChecks(db: D1Database, userId: string, name: string) {
  const skill = await getSkill(db, userId, name);
  const checks = (
    await db
      .prepare(
        "SELECT c.version,c.result,c.tool,c.checkedAt FROM skill_checks c JOIN skills s ON s.id=c.skillId WHERE s.userId=? AND s.name=? AND c.result IS NOT NULL ORDER BY c.checkedAt DESC,c.rowid DESC",
      )
      .bind(userId, name)
      .all<{ version: number; result: Result; tool: string; checkedAt: number }>()
  ).results;
  return {
    current: standing(
      skill.version,
      checks.filter((c) => c.version === skill.version).map((c) => c.result),
    ),
    checks,
  };
}
