// Local Bagaj for evals: the production worker bundle on Miniflare with a throwaway D1.
// Seeds one QA user, an OAuth grant for the eval token and the task's skills/settings,
// then serves http://localhost:8787 and logs every MCP request to /var/lib/bagaj/mcp.jsonl.
// Requests without Authorization get the eval token, so harnesses that cannot send MCP headers
// (Copilot CLI under Harbor) connect too and no task config holds a credential.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { Miniflare } from "miniflare";

const ROOT = process.env.BAGAJ_ROOT ?? "/opt/bagaj";
const STATE = process.env.BAGAJ_STATE ?? "/var/lib/bagaj";
const ORIGIN = "http://localhost:8787";
const LOG = `${STATE}/mcp.jsonl`;
const token = "evaltoken-evaltoken-evaltoken-evaltoken-123";
mkdirSync(STATE, { recursive: true });

const mf = new Miniflare({
  modules: [{ type: "ESModule", path: `${ROOT}/worker/index.js` }],
  compatibilityDate: "2026-07-01",
  compatibilityFlags: ["nodejs_compat"],
  d1Databases: { DB: "bagaj-eval" },
  d1Persist: `${STATE}/d1`,
  bindings: {
    APP_ORIGIN: ORIGIN,
    AUTH_SECRET: "eval-only-secret-with-at-least-32-characters",
  },
  serviceBindings: { ASSETS: () => new Response("assets", { status: 404 }) },
});
const db = await mf.getD1Database("DB");

const fresh = !existsSync(`${STATE}/seeded`);
if (fresh) {
  for (const file of readdirSync(`${ROOT}/migrations`).filter((f) => f.endsWith(".sql")).sort())
    for (const stmt of readFileSync(`${ROOT}/migrations/${file}`, "utf8")
      .split("-- statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(stmt).run();
  const seed = JSON.parse(readFileSync(`${ROOT}/seed.json`, "utf8"));
  const now = Date.now(),
    user = "qa-user";
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  await db.batch([
    db
      .prepare(
        "INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,?,?)",
      )
      .bind(user, "QA", "qa@example.test", new Date(now).toISOString(), new Date(now).toISOString()),
    db
      .prepare("INSERT INTO oauth_clients(clientId,clientName,redirectUris,createdAt) VALUES(?,?,?,?)")
      .bind("eval-client", seed.clientName ?? "eval", "[]", now),
    db
      .prepare(
        "INSERT INTO oauth_tokens(id,userId,clientId,resource,accessTokenHash,refreshTokenHash,accessExpiresAt,refreshExpiresAt,createdAt) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .bind("eval-grant", user, "eval-client", `${ORIGIN}/mcp`, sha(token), sha(token + "r"), now + 864e5, now + 864e5, now),
    db
      .prepare("INSERT INTO settings(userId,updateMode,excerpts) VALUES(?,?,?)")
      .bind(user, seed.settings?.updateMode ?? "auto", seed.settings?.excerpts ? 1 : 0),
  ]);
  for (const skill of seed.skills ?? []) {
    const id = `seed-${skill.name}`,
      description = skill.content.match(/^description:\s*(.*)$/m)[1].trim(),
      created = now - (skill.createdDaysAgo ?? 0) * 864e5,
      versions = [...(skill.versions ?? []), skill.content],
      // { path: text }, the same for every version.
      files = Object.entries(skill.files ?? {}).map(([path, text]) => ({
        path,
        digest: sha(text),
        size: Buffer.byteLength(text),
        data: Buffer.from(text).toString("base64"),
      }));
    await db.batch([
      db
        .prepare(
          "INSERT INTO skills(id,userId,name,description,content,version,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(id, user, skill.name, description, skill.content, versions.length, created, created),
      ...versions.map((content, i) => db
        .prepare(
          "INSERT INTO skill_versions(skillId,version,content,files,source,note,createdAt) VALUES(?,?,?,?,'web',NULL,?)",
        )
        .bind(id, i + 1, content, JSON.stringify(files.map(({ data, ...file }) => file)), created)),
      ...files.flatMap(({ digest, size, data }) => [
        db.prepare("INSERT INTO files(userId,digest,size,run,createdAt) VALUES(?,?,?,0,?)").bind(user, digest, size, created),
        db.prepare("INSERT INTO file_parts(userId,digest,part,data) VALUES(?,?,0,?)").bind(user, digest, data),
      ]),
      ...(skill.context ? [db.prepare("INSERT INTO skill_contexts(skillId,projects,ais) VALUES(?,?,?)")
        .bind(id, JSON.stringify(skill.context.projects ?? []), JSON.stringify(skill.context.ais ?? []))] : []),
      ...(skill.state !== undefined ? [db
        .prepare("INSERT INTO skill_states(skillId,content,previous,revision,updatedAt) VALUES(?,?,'',1,?)")
        .bind(id, skill.state, created)] : []),
    ]);
  }
  appendFileSync(`${STATE}/seeded`, new Date(now).toISOString());
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const headers = Object.fromEntries(
    Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
  );
  headers.authorization ??= `Bearer ${token}`;
  const response = await mf.dispatchFetch(ORIGIN + req.url, {
    method: req.method,
    headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
  });
  const out = Buffer.from(await response.arrayBuffer());
  if (req.url.startsWith("/mcp") && req.method === "POST") {
    let request = null,
      reply = null;
    try {
      request = JSON.parse(body.toString("utf8"));
    } catch {}
    try {
      reply = JSON.parse(out.toString("utf8"));
    } catch {}
    appendFileSync(
      LOG,
      JSON.stringify({
        at: Date.now(),
        status: response.status,
        method: request?.method ?? null,
        uri: request?.params?.uri ?? null,
        tool: request?.method === "tools/call" ? request.params?.name : null,
        arguments: request?.method === "tools/call" ? request.params?.arguments : null,
        isError: reply?.result?.isError ?? Boolean(reply?.error),
        userAgent: req.headers["user-agent"] ?? null,
      }) + "\n",
    );
  }
  const h = {};
  response.headers.forEach((v, k) => { h[k] = v; });
  delete h["content-encoding"];
  delete h["content-length"];
  res.writeHead(response.status, h);
  res.end(out);
}).listen(8787, () => console.log(`bagaj eval worker on ${ORIGIN}`));
