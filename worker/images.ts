import { DomainError, missing } from "./skills";

export async function getImage(db: D1Database, userId: string, name: string) {
  const row = await db
    .prepare(
      "SELECT i.type,i.data FROM skill_images i JOIN skills s ON s.id=i.skillId WHERE s.userId=? AND s.name=?",
    )
    .bind(userId, name)
    .first<{ type: string; data: number[] }>();
  if (!row) return missing();
  return { type: row.type, data: new Uint8Array(row.data) };
}
export async function getImageDate(db: D1Database, userId: string, name: string) {
  const row = await db
    .prepare(
      "SELECT i.updatedAt FROM skills s LEFT JOIN skill_images i ON i.skillId=s.id WHERE s.userId=? AND s.name=?",
    )
    .bind(userId, name)
    .first<{ updatedAt: number | null }>();
  if (!row) return missing();
  return row.updatedAt;
}
export async function saveImage(db: D1Database, userId: string, name: string, bytes: Uint8Array) {
  if (bytes.length > 102400)
    throw new DomainError(413, "too_large", "The image must be 100 KB or smaller.");
  const starts = (signature: number[], offset = 0) =>
    signature.every((v, i) => bytes[offset + i] === v);
  const type = starts([137, 80, 78, 71, 13, 10, 26, 10])
    ? "image/png"
    : starts([255, 216, 255])
      ? "image/jpeg"
      : starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8)
        ? "image/webp"
        : null;
  if (!type)
    throw new DomainError(400, "invalid_request", "The image must be a PNG, JPEG or WebP file.");
  const result = await db
    .prepare(
      "INSERT INTO skill_images(skillId,type,data,updatedAt) SELECT id,?,?,? FROM skills WHERE userId=? AND name=? ON CONFLICT(skillId) DO UPDATE SET type=excluded.type,data=excluded.data,updatedAt=MAX(excluded.updatedAt,skill_images.updatedAt+1)",
    )
    .bind(type, Array.from(bytes), Date.now(), userId, name)
    .run();
  if (!result.meta.changes) return missing();
  return (await getImageDate(db, userId, name)) as NonNullable<
    Awaited<ReturnType<typeof getImageDate>>
  >;
}
export async function deleteImage(db: D1Database, userId: string, name: string) {
  await getImageDate(db, userId, name);
  await db
    .prepare(
      "DELETE FROM skill_images WHERE skillId=(SELECT id FROM skills WHERE userId=? AND name=?)",
    )
    .bind(userId, name)
    .run();
}
