export type User = { id: string; email: string; name: string; admin?: boolean };
export type Grant = { email: string; createdAt: number };
export type Skill = {
  name: string;
  description: string;
  content: string;
  version: number;
  updatedAt: number;
};
export type SkillState = {
  enabled: boolean;
  content: string;
  previous: string;
  revision: number;
  updatedAt: number | null;
};
export type SkillSummary = Omit<Skill, "content"> & { image: number | null };
export type VersionSummary = {
  version: number;
  source: "mcp" | "web";
  note: string | null;
  createdAt: number;
};
export type Version = VersionSummary & { content: string; diff: string };
export type Settings = {
  updateMode: "auto" | "confirm";
  excerpts: boolean;
  cleanupFrequency: "off" | "weekly" | "monthly";
};
export type Usage = {
  plan: "free" | "plus" | "unlimited";
  skills: number;
  characters: number;
  /** null = no limit (unlimited plan). */
  limits: { skills: number | null; characters: number | null };
  billing: {
    enabled: boolean;
    status: string | null;
    currentPeriodEnd: number | null;
    cancelAtPeriodEnd: boolean | null;
    withdrawUntil: number | null;
  };
};
export type Connection = {
  clientId: string;
  clientName: string;
  connectedAt: number;
  lastUsedAt: number | null;
};
export type OAuthBody = {
  expectedUserId: string;
  client_id: string | null;
  redirect_uri: string | null;
  code_challenge: string | null;
  response_type: string | null;
  code_challenge_method: string | null;
  state: string | null;
  resource?: string;
  scope?: string;
};
export function oauthDecisionBody(search: string, expectedUserId: string): OAuthBody {
  const p = new URLSearchParams(search);
  const values = Object.fromEntries(p);
  return {
    expectedUserId,
    client_id: values.client_id ?? null,
    redirect_uri: values.redirect_uri ?? null,
    code_challenge: values.code_challenge ?? null,
    response_type: values.response_type ?? null,
    code_challenge_method: values.code_challenge_method ?? null,
    state: values.state ?? null,
    ...(p.has("resource") ? { resource: values.resource } : {}),
    ...(p.has("scope") ? { scope: values.scope } : {}),
  };
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    method,
    credentials: "include",
    headers:
      body === undefined
        ? undefined
        : { "Content-Type": body instanceof Blob ? body.type : "application/json" },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = data as { message?: string; error?: string };
    throw new ApiError(
      failure.message || failure.error || `Request failed (${response.status})`,
      response.status,
    );
  }
  return data as T;
}
const skillPath = (name: string) => `/api/skills/${encodeURIComponent(name)}`;
export const imageUrl = (name: string, version: number) => `${skillPath(name)}/image?v=${version}`;
export const api = {
  me: () => request<{ user: User }>("/api/me"),
  grants: () => request<{ grants: Grant[] }>("/api/admin/grants"),
  addGrant: (email: string) => request<{ grant: Grant }>("/api/admin/grants", "POST", { email }),
  removeGrant: (email: string) =>
    request<{ ok: true }>(`/api/admin/grants/${encodeURIComponent(email)}`, "DELETE"),
  authProviders: () => request<{ google: boolean }>("/api/auth-providers"),
  googleSignIn: async (callbackURL: string, errorCallbackURL: string) => {
    const data = await request<{ url: string }>("/api/auth/sign-in/social", "POST", {
      provider: "google",
      callbackURL,
      errorCallbackURL,
    });
    window.location.href = data.url;
  },
  signIn: (email: string, password: string) =>
    request<unknown>("/api/auth/sign-in/email", "POST", { email, password }),
  signUp: (email: string, password: string, name: string) =>
    request<unknown>("/api/auth/sign-up/email", "POST", { email, password, name }),
  // Better Auth refuses a POST without a JSON body (415). keepalive lets the sign-out finish
  // even if the user navigates away right after clicking.
  signOut: () => request<unknown>("/api/auth/sign-out", "POST", {}, { keepalive: true }),
  skills: () => request<{ skills: SkillSummary[] }>("/api/skills"),
  skill: (name: string) => request<{ skill: Skill & { image: number | null } }>(skillPath(name)),
  saveImage: (name: string, blob: Blob) =>
    request<{ image: number }>(`${skillPath(name)}/image`, "PUT", blob),
  removeImage: (name: string) => request<{ ok: true }>(`${skillPath(name)}/image`, "DELETE"),
  state: (name: string) => request<{ state: SkillState }>(`${skillPath(name)}/state`),
  saveState: (name: string, content: string, revision: number) =>
    request<{ state: SkillState; changed: boolean }>(`${skillPath(name)}/state`, "PUT", {
      content,
      revision,
    }),
  saveSkill: (name: string, content: string, note?: string) =>
    request<{ skill: Skill; changed: boolean; version: number; diff: string }>(
      skillPath(name),
      "PUT",
      { content, ...(note ? { note } : {}) },
    ),
  deleteSkill: (name: string) => request<{ ok: true }>(skillPath(name), "DELETE"),
  versions: (name: string) =>
    request<{ versions: VersionSummary[] }>(`${skillPath(name)}/versions`),
  version: (name: string, version: number) =>
    request<{ version: Version }>(`${skillPath(name)}/versions/${version}`),
  usage: () => request<Usage>("/api/usage"),
  plus: () => request<{ available: boolean }>("/api/plus"),
  checkout: () => request<{ url: string }>("/api/billing/checkout", "POST", {}),
  syncBilling: (sessionId: string) => request<Usage>("/api/billing/sync", "POST", { sessionId }),
  cancelPlus: () => request<Usage>("/api/billing/cancel", "POST", {}),
  resumePlus: () => request<Usage>("/api/billing/resume", "POST", {}),
  withdrawPlus: () =>
    request<{ refunded: number; currency: string; withdrawnAt: number }>(
      "/api/billing/withdraw",
      "POST",
      {},
    ),
  settings: () => request<Settings>("/api/settings"),
  saveSettings: (settings: Partial<Settings>) =>
    request<Settings>("/api/settings", "PUT", settings),
  connections: () => request<{ connections: Connection[] }>("/api/connections"),
  disconnect: (id: string) =>
    request<{ ok: true }>(`/api/connections/${encodeURIComponent(id)}`, "DELETE"),
  oauthRequest: (query: string) =>
    request<{ clientName: string; redirectUri: string }>(`/api/oauth/request${query}`),
  oauthDecision: (decision: "approve" | "deny", body: OAuthBody) =>
    request<{ redirect: string }>(`/api/oauth/${decision}`, "POST", body),
};
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";
export function relative(date: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - date) / 1000));
  if (seconds < 60) return "just now";
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [31536000, "year"],
    [2592000, "month"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  const [size, unit] = units.find(([n]) => seconds >= n)!;
  return new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }).format(
    -Math.floor(seconds / size),
    unit,
  );
}
