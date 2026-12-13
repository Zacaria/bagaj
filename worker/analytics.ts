import type { Env } from "./index";

/**
 * Product events written to Workers Analytics Engine (dataset `bagaj_events`).
 * Each row: index1 = pseudonymous user key, blob1 = event, blob2 = detail, blob3 = AI tool, blob4 = outcome.
 * Never pass emails, skill text, prompts or tool arguments here.
 */
export type Event = "signup" | "connect" | "mcp_call" | "skill_created" | "skill_updated";

/** Groups an OAuth client name into the AI tool families the KPI report splits by. */
export function aiTool(clientName: string | null | undefined) {
  const n = (clientName ?? "").toLowerCase();
  if (n.includes("chatgpt") || n.includes("openai")) return "chatgpt";
  if (n.includes("codex")) return "codex";
  if (n.includes("copilot") || n.includes("vscode") || n.includes("visual studio"))
    return "copilot";
  if (n.includes("gemini")) return "gemini";
  if (n.includes("claude")) return "claude";
  return "other";
}

/** Stable pseudonymous key: HMAC of the user id with the server secret, so a key cannot be traced back without it. */
export async function userKey(env: Pick<Env, "AUTH_SECRET">, userId: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("analytics:" + userId),
  );
  return Array.from(new Uint8Array(mac).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Adds one MCP tool call (read or write) to the account's daily counter in D1 `mcp_usage_days`.
 * Row = (userKey, UTC day, calls): the same pseudonymous key as `track`, never the tool arguments.
 */
export async function countMcpCall(env: Pick<Env, "AUTH_SECRET" | "DB">, userId: string) {
  try {
    await env.DB.prepare(
      "INSERT INTO mcp_usage_days (userKey, day, calls) VALUES (?, ?, 1) ON CONFLICT(userKey, day) DO UPDATE SET calls = calls + 1",
    )
      .bind(await userKey(env, userId), new Date().toISOString().slice(0, 10))
      .run();
  } catch {
    console.error("usage count failed");
  }
}

export async function track(
  env: Pick<Env, "AUTH_SECRET" | "EVENTS">,
  event: Event,
  userId: string,
  fields: { detail?: string; tool?: string; outcome?: "ok" | "error" } = {},
) {
  if (!env.EVENTS) return;
  try {
    env.EVENTS.writeDataPoint({
      indexes: [await userKey(env, userId)],
      blobs: [event, fields.detail ?? "", fields.tool ?? "", fields.outcome ?? "ok"],
      doubles: [1],
    });
  } catch {
    console.error("analytics write failed");
  }
}
