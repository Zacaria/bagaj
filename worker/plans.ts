export const PLANS = {
  free: { skills: 25, characters: 150_000 },
  plus: { skills: 100, characters: 1_000_000 },
  unlimited: { skills: Infinity, characters: Infinity },
} as const;
export type Plan = keyof typeof PLANS;
export const SETTINGS_PLAN_URL = "https://bagaj.io/settings#plan";

/** Comma-separated addresses, trimmed and lowercased. */
export const emailList = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
export async function planFor(db: D1Database, userId: string): Promise<Plan> {
  const row = await db
    .prepare(
      "SELECT u.emailVerified, s.status, EXISTS(SELECT 1 FROM plan_grants g WHERE g.email=lower(u.email)) AS granted FROM user u LEFT JOIN subscriptions s ON s.userId=u.id WHERE u.id=?",
    )
    .bind(userId)
    .first<{ emailVerified: number; status: string | null; granted: number }>();
  if (row?.emailVerified && row.granted) return "unlimited";
  return row?.status && ["active", "trialing", "past_due"].includes(row.status) ? "plus" : "free";
}

const finite = (n: number) => (Number.isFinite(n) ? n : null);
export async function getUsage(db: D1Database, userId: string) {
  const plan = await planFor(db, userId);
  const usage = await db
    .prepare(
      "SELECT COUNT(*) AS skills, COALESCE(SUM(length(content)), 0) AS characters FROM skills WHERE userId=?",
    )
    .bind(userId)
    .first<{ skills: number; characters: number }>();
  const limits = PLANS[plan];
  return {
    plan,
    skills: usage!.skills,
    characters: usage!.characters,
    // JSON has no Infinity: an unlimited plan reports null limits.
    limits: { skills: finite(limits.skills), characters: finite(limits.characters) },
  };
}
