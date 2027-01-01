import type { Env } from "./index";

export const selfHosted = (env: Pick<Env, "SELF_HOSTED">) => env.SELF_HOSTED === "true";
export const PLANS = {
  free: { skills: 25, characters: 150_000, files: 20 * 1024 * 1024 },
  plus: { skills: 100, characters: 1_000_000, files: 200 * 1024 * 1024 },
  unlimited: { skills: Infinity, characters: Infinity, files: Infinity },
} as const;
export type Plan = keyof typeof PLANS;
export const SETTINGS_PLAN_URL = "https://bagaj.io/settings#plan";

/** Comma-separated addresses, trimmed and lowercased. */
export const emailList = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
export async function planFor(env: Pick<Env, "DB" | "SELF_HOSTED">, userId: string): Promise<Plan> {
  if (selfHosted(env)) return "unlimited";
  const row = await env.DB.prepare(
    "SELECT u.emailVerified, s.status, EXISTS(SELECT 1 FROM plan_grants g WHERE g.email=lower(u.email)) AS granted FROM user u LEFT JOIN subscriptions s ON s.userId=u.id WHERE u.id=?",
  )
    .bind(userId)
    .first<{ emailVerified: number; status: string | null; granted: number }>();
  if (row?.emailVerified && row.granted) return "unlimited";
  return row?.status && ["active", "trialing", "past_due"].includes(row.status) ? "plus" : "free";
}

const finite = (n: number) => (Number.isFinite(n) ? n : null);
export async function getUsage(env: Pick<Env, "DB" | "SELF_HOSTED">, userId: string) {
  const plan = await planFor(env, userId);
  const usage = await env.DB.prepare(
    "SELECT COUNT(*) AS skills, COALESCE(SUM(length(content)), 0) AS characters, (SELECT COALESCE(SUM(size),0) FROM files WHERE userId=?) AS files FROM skills WHERE userId=?",
  )
    .bind(userId, userId)
    .first<{ skills: number; characters: number; files: number }>();
  const limits = PLANS[plan];
  return {
    plan,
    skills: (usage as NonNullable<typeof usage>).skills,
    characters: (usage as NonNullable<typeof usage>).characters,
    files: (usage as NonNullable<typeof usage>).files,
    // JSON has no Infinity: an unlimited plan reports null limits.
    limits: {
      skills: finite(limits.skills),
      characters: finite(limits.characters),
      files: finite(limits.files),
    },
  };
}
