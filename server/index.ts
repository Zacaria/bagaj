import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { extname, join } from "node:path";
import worker, { type Env } from "../worker/index";
import { MAX_UPLOAD } from "../worker/import-limits";
import { d1 } from "./d1";
import { migrate, openDatabase } from "./database";

let origin: string;
try {
  if (!/^https?:\/\/[^/?#@]+\/?$/i.test(process.env.APP_ORIGIN ?? "")) throw new Error();
  origin = new URL(process.env.APP_ORIGIN as string).origin;
} catch {
  console.error(
    "Set APP_ORIGIN to the address people open, for example https://bagaj.example.com, without a path.",
  );
  process.exit(1);
}
const dir = process.env.DATA_DIR || "/data";
mkdirSync(dir, { recursive: true });
const secretPath = join(dir, "auth-secret");
if (!existsSync(secretPath)) {
  const temp = join(dir, `.auth-secret-${randomBytes(12).toString("hex")}`);
  writeFileSync(temp, randomBytes(48).toString("base64"), { mode: 0o600, flag: "wx" });
  renameSync(temp, secretPath);
}
const secret = readFileSync(secretPath, "utf8").trim();
if (secret.length < 32) {
  console.error("The auth-secret file must contain at least 32 characters.");
  process.exit(1);
}
const db = openDatabase(dir);
migrate(db);
const files = new Map<string, string>();
const root = join(process.cwd(), "dist");
function collect(dir: string, prefix = "") {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) collect(join(dir, entry.name), path);
    else if (entry.isFile() && entry.name !== "_headers") files.set(path, join(dir, entry.name));
  }
}
collect(root);
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
function limiter(max: number) {
  let counts = new Map<string, number>();
  let end = Date.now() + 60_000;
  return {
    async limit({ key }: { key: string }) {
      if (Date.now() >= end) {
        counts = new Map();
        end = Date.now() + 60_000;
      }
      const count = (counts.get(key) || 0) + 1;
      counts.set(key, count);
      return { success: count <= max };
    },
  };
}
const env = {
  DB: d1(db),
  SELF_HOSTED: "true",
  SIGNUPS_OPEN: process.env.SIGNUPS_OPEN,
  APP_ORIGIN: origin,
  AUTH_SECRET: secret,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || undefined,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || undefined,
  REGISTRATION_LIMITER: limiter(10),
  AUTH_ATTEMPT_LIMITER: limiter(20),
  ASSETS: {
    async fetch(request: Request) {
      if (request.method !== "GET" && request.method !== "HEAD")
        return new Response(null, { status: 405 });
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(request.url).pathname);
      } catch {
        pathname = "/";
      }
      const file = files.get(pathname) || (files.get("/index.html") as string);
      return new Response(request.method === "HEAD" ? null : readFileSync(file), {
        headers: {
          "content-type": types[extname(file)] || "application/octet-stream",
          "cache-control":
            files.has(pathname) && pathname.startsWith("/assets/")
              ? "public, max-age=31536000, immutable"
              : "no-cache",
        },
      });
    },
  },
} as unknown as Env;
const server = createServer(async (req, res) => {
  try {
    if (!req.url?.startsWith("/")) {
      res.writeHead(400).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    if (req.method !== "GET" && req.method !== "HEAD") {
      for await (const chunk of req) {
        size += chunk.length;
        const limit = req.url.startsWith("/api/upload/")
          ? MAX_UPLOAD
          : (/^\/api\/(?:import|files)/.test(req.url) ? 12 : 2) * 1024 * 1024;
        if (size > limit) {
          res.writeHead(413, { "content-type": "application/json", connection: "close" });
          res.end(JSON.stringify({ error: "too_large", message: "Request body is too large." }));
          return;
        }
        chunks.push(chunk);
      }
    }
    const headers = new Headers();
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      if (!name.startsWith(":")) headers.append(name, req.rawHeaders[i + 1]);
    }
    const forwarded = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
    const ip =
      process.env.TRUST_PROXY === "true" && forwarded && isIP(forwarded)
        ? forwarded
        : req.socket.remoteAddress || "";
    // The worker's limiter reads the first, Better Auth the second: a client must not choose them.
    headers.set("CF-Connecting-IP", ip);
    headers.set("X-Forwarded-For", ip);
    const request = new Request(origin + req.url, {
      method: req.method,
      headers,
      ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
    });
    const response = await worker.fetch(request, env);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
      if (name !== "set-cookie") res.setHeader(name, value);
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader("set-cookie", cookies);
    res.end(req.method === "HEAD" ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal_error", message: "Internal server error." }));
  }
});
server.listen(Number(process.env.PORT || 8787), () => console.log(`Bagaj is running at ${origin}`));
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
