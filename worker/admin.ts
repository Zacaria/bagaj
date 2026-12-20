import type { Env } from "./index";
import { emailList } from "./plans";
import { DomainError } from "./skills";

export const isAdmin = (env: Env, user: { email: string; emailVerified: boolean }) =>
  user.emailVerified === true && emailList(env.ADMIN_EMAILS).includes(user.email.toLowerCase());

export async function listGrants(db: D1Database) {
  const rows = await db
    .prepare("SELECT email, createdAt FROM plan_grants ORDER BY createdAt DESC, email ASC")
    .all();
  return { grants: rows.results };
}

export async function addGrant(db: D1Database, value: unknown) {
  if (typeof value !== "string")
    throw new DomainError(400, "invalid_email", "Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (!email.includes("@") || email.length > 254)
    throw new DomainError(400, "invalid_email", "Enter a valid email address.");
  await db
    .prepare("INSERT OR IGNORE INTO plan_grants(email, createdAt) VALUES (?, ?)")
    .bind(email, Date.now())
    .run();
  const grant = await db
    .prepare("SELECT email, createdAt FROM plan_grants WHERE email=?")
    .bind(email)
    .first();
  return { grant };
}

export async function removeGrant(db: D1Database, email: string) {
  await db.prepare("DELETE FROM plan_grants WHERE email=?").bind(email.trim().toLowerCase()).run();
  return { ok: true };
}
