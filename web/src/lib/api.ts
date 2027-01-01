export type ImportItem = {
  name: string | null;
  description: string | null;
  status: "new" | "invalid" | "identical" | "conflict";
  version: number | null;
  suggestion: string | null;
  reason: string | null;
};
export type Share = {
  token: string;
  createdAt: number;
  skills: { name: string; version: number }[];
};
/** `run`: its first bytes say that a computer can run it. */
export type SkillFile = { path: string; digest: string; size: number; run?: true };
export type FileChange = { path: string; change: "added" | "removed" | "changed" };
export type SharedSkill = {
  name: string;
  description: string;
  content: string;
  files: SkillFile[];
};
export type User = { id: string; email: string; name: string; admin?: boolean };
export type Grant = { email: string; createdAt: number };
export type Skill = {
  name: string;
  description: string;
  content: string;
  version: number;
  updatedAt: number;
  files: SkillFile[];
};
export type SkillState = {
  enabled: boolean;
  content: string;
  previous: string;
  revision: number;
  updatedAt: number | null;
};
export type SkillCheck = {
  version: number;
  result: "helps" | "no_difference" | "worse";
  tool: "claude" | "chatgpt" | "codex" | "copilot" | "gemini" | "other";
  checkedAt: number;
};
export type SkillTest = {
  number: number;
  situation: string;
  expected: string;
  createdAt: number;
  results: { version: number; passed: boolean; tool: SkillCheck["tool"]; checkedAt: number }[];
};
export type SkillChecks = {
  current: {
    version: number;
    status: SkillCheck["result"] | "not_checked";
    checks: number;
    helps: number;
    noDifference: number;
    worse: number;
  };
  checks: SkillCheck[];
  tests: SkillTest[];
};
export type SkillSummary = Omit<Skill, "content" | "files"> & { image: number | null };
export type VersionSummary = {
  version: number;
  source: "mcp" | "web";
  note: string | null;
  createdAt: number;
};
export type Version = VersionSummary & {
  content: string;
  diff: string;
  files: SkillFile[];
  fileChanges: FileChange[];
};
export type Settings = {
  updateMode: "auto" | "confirm";
  excerpts: boolean;
  cleanupFrequency: "off" | "weekly" | "monthly";
};
export type Usage = {
  plan: "free" | "plus" | "unlimited";
  skills: number;
  characters: number;
  /** Bytes. */
  files: number;
  /** null = no limit (unlimited plan). */
  limits: { skills: number | null; characters: number | null; files: number | null };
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
    public names: string[] = [],
    public code = "",
  ) {
    super(message);
  }
}
async function failure(response: Response) {
  const data = (await response.json().catch(() => ({}))) as {
    message?: string;
    error?: string;
    names?: string[];
  };
  return new ApiError(
    data.message || data.error || `Request failed (${response.status})`,
    response.status,
    data.names,
    data.error,
  );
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
  if (!response.ok) throw await failure(response);
  return (await response.json().catch(() => ({}))) as T;
}
async function bytes(path: string) {
  const response = await fetch(path, { credentials: "include" });
  if (!response.ok) throw await failure(response);
  return new Uint8Array(await response.arrayBuffer());
}
const skillPath = (name: string) => `/api/skills/${encodeURIComponent(name)}`;
export const imageUrl = (name: string, version: number) => `${skillPath(name)}/image?v=${version}`;
export const api = {
  previewImport: (skills: { content: string; files: Pick<SkillFile, "path" | "digest">[] }[]) =>
    request<{ items: ImportItem[] }>("/api/import/preview", "POST", { skills }),
  uploadFile: (file: Uint8Array) =>
    request<{ digest: string; size: number }>(
      "/api/files",
      "PUT",
      new Blob([file as BlobPart], { type: "application/octet-stream" }),
    ),
  importSkills: (
    skills: {
      name: string;
      content: string;
      version: number;
      files: Pick<SkillFile, "path" | "digest">[];
    }[],
    note?: string,
  ) =>
    request<{ created: number; updated: number }>("/api/import", "POST", {
      skills,
      ...(note === undefined ? {} : { note }),
    }),
  exportSkills: async (): Promise<Blob> => {
    const response = await fetch("/api/export", { credentials: "include" });
    if (!response.ok) throw await failure(response);
    return response.blob();
  },
  shares: () => request<{ shares: Share[] }>("/api/shares"),
  createShare: (skills: Share["skills"]) =>
    request<{ share: Share }>("/api/shares", "POST", { skills }),
  revokeShare: (token: string) =>
    request<{ ok: true }>(`/api/shares/${encodeURIComponent(token)}`, "DELETE"),
  shared: (token: string) =>
    request<{ skills: SharedSkill[] }>(`/api/shared/${encodeURIComponent(token)}`),
  sharedFile: (token: string, skill: string, path: string) =>
    bytes(`/api/shared/${encodeURIComponent(token)}/files?${new URLSearchParams({ skill, path })}`),
  skillFile: (name: string, path: string, version?: number) =>
    bytes(
      `${skillPath(name)}/files?${new URLSearchParams({ path, ...(version ? { version: String(version) } : {}) })}`,
    ),
  restoreSkill: (name: string, version: number) =>
    request<{ skill: Skill; changed: boolean; version: number; diff: string }>(
      `${skillPath(name)}/restore`,
      "POST",
      { version },
    ),
  me: () => request<{ user: User }>("/api/me"),
  grants: () => request<{ grants: Grant[] }>("/api/admin/grants"),
  addGrant: (email: string) => request<{ grant: Grant }>("/api/admin/grants", "POST", { email }),
  removeGrant: (email: string) =>
    request<{ ok: true }>(`/api/admin/grants/${encodeURIComponent(email)}`, "DELETE"),
  authProviders: () => request<{ google: boolean; signups?: false }>("/api/auth-providers"),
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
  context: (name: string) =>
    request<{ context: { projects: string[]; ais: string[] } }>(`${skillPath(name)}/context`),
  saveContext: (name: string, context: { projects: string[]; ais: string[] }) =>
    request<{ context: { projects: string[]; ais: string[] } }>(
      `${skillPath(name)}/context`,
      "PUT",
      context,
    ),
  saveImage: (name: string, blob: Blob) =>
    request<{ image: number }>(`${skillPath(name)}/image`, "PUT", blob),
  removeImage: (name: string) => request<{ ok: true }>(`${skillPath(name)}/image`, "DELETE"),
  state: (name: string) => request<{ state: SkillState }>(`${skillPath(name)}/state`),
  checks: (name: string) => request<SkillChecks>(`${skillPath(name)}/checks`),
  deleteTest: (name: string, number: number) =>
    request<{ ok: true }>(`${skillPath(name)}/tests/${number}`, "DELETE"),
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
  const [size, unit] = units.find(([n]) => seconds >= n) as (typeof units)[number];
  return new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }).format(
    -Math.floor(seconds / size),
    unit,
  );
}
