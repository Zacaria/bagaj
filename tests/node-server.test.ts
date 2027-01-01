import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { d1 } from "../server/d1";

test("D1 statements and atomic batches", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE t(id INTEGER PRIMARY KEY, b INTEGER, data BLOB)");
  const db = d1(raw);
  assert.equal(await db.prepare("SELECT * FROM t").first(), null);
  const stmt = db.prepare("INSERT INTO t VALUES(?,?,?)");
  const first = stmt.bind(1, true, [1, 2]);
  const second = stmt.bind(2, false, new Uint8Array([3]).buffer);
  assert.equal((await first.run()).meta.changes, 1);
  assert.equal((await second.all()).meta.changes, 1);
  assert.deepEqual(await db.prepare("SELECT b, data FROM t WHERE id=1").first(), {
    b: 1,
    data: new Uint8Array([1, 2]),
  });
  assert.equal(
    (await db.prepare("UPDATE t SET b=0 WHERE id=1 RETURNING id").all()).meta.changes,
    1,
  );
  assert.equal((await db.prepare("DELETE FROM t WHERE id=99").run()).meta.changes, 0);
  assert.equal((await db.prepare("SELECT * FROM t").all()).meta.changes, 0);
  assert.throws(() => stmt.bind(undefined));
  await db.batch([
    db.prepare("INSERT INTO t(id) VALUES(3)"),
    db.prepare("INSERT INTO t(id) VALUES(4)"),
  ]);
  await assert.rejects(
    db.batch([
      db.prepare("INSERT INTO t(id) VALUES(5)"),
      db.prepare("INSERT INTO t(id) VALUES(1)"),
    ]),
  );
  assert.equal(await db.prepare("SELECT id FROM t WHERE id=5").first(), null);
  assert.ok(await db.prepare("SELECT id FROM t WHERE id=4").first());
  raw.close();
});

test("real server: assets, authentication, rate limiting, persistence and password command", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, statSync, rmSync } =
    await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const dir = mkdtempSync(join(tmpdir(), "bagaj-node-"));
  mkdirSync(join(dir, "dist/assets"), { recursive: true });
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "dist/index.html"), "INDEX");
  writeFileSync(join(dir, "dist/assets/x.js"), "ASSET");
  writeFileSync(join(dir, "dist/_headers"), "SECRET");
  symlinkSync(join(process.cwd(), "worker"), join(dir, "worker"));
  const port = await new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const address = s.address();
      assert.ok(address && typeof address !== "string");
      const port = address.port;
      s.close(() => resolve(port));
    });
  });
  const origin = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APP_ORIGIN: origin,
    PORT: String(port),
    DATA_DIR: join(dir, "data"),
  };
  delete env.NODE_ENV;
  let child: ReturnType<typeof spawn>;
  async function start(trust = false) {
    child = spawn(
      process.execPath,
      ["--import", import.meta.resolve("tsx"), join(process.cwd(), "server/index.ts")],
      { cwd: dir, env: { ...env, TRUST_PROXY: String(trust) }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    assert.ok(child.stdout);
    assert.ok(child.stderr);
    child.stdout.on("data", (v) => (output += v));
    child.stderr.on("data", (v) => (output += v));
    for (let i = 0; i < 400; i++) {
      if (output.includes("Bagaj is running")) return;
      if (child.exitCode !== null) throw new Error(output);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(output);
  }
  async function stop() {
    const exited = new Promise((resolve) =>
      child.once("exit", (code: number | null) => resolve(code)),
    );
    child.kill("SIGTERM");
    assert.equal(await exited, 0);
  }
  t.after(() => {
    if (child && child.exitCode === null) child.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  });
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(origin + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  await start();
  assert.equal(await (await fetch(origin)).text(), "INDEX");
  assert.equal(await (await fetch(origin + "/missing")).text(), "INDEX");
  assert.equal(await (await fetch(origin + "/_headers")).text(), "INDEX");
  const shared = await fetch(origin + "/s/any");
  assert.equal(await shared.text(), "INDEX");
  assert.equal(shared.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(await (await fetch(origin + "/..%2f..")).text(), "INDEX");
  const asset = await fetch(origin + "/assets/x.js");
  const contentType = asset.headers.get("content-type");
  const cacheControl = asset.headers.get("cache-control");
  assert.ok(contentType);
  assert.ok(cacheControl);
  assert.match(contentType, /javascript/);
  assert.match(cacheControl, /immutable/);
  assert.equal((await post("/", {})).status, 405);
  const email = "owner@example.test",
    password = "Synthetic-password-123";
  const signup = await post("/api/auth/sign-up/email", { email, password, name: "Owner" });
  assert.equal(signup.status, 200, await signup.clone().text());
  let cookie = signup.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  assert.equal(
    (
      await post("/api/auth/sign-up/email", {
        email: "other@example.test",
        password,
        name: "Other",
      })
    ).status,
    403,
  );
  const oversized = await fetch(origin + "/", {
    method: "POST",
    body: "a".repeat(2 * 1024 * 1024 + 1),
  });
  assert.equal(oversized.status, 413);
  assert.equal(((await oversized.json()) as { error: string }).error, "too_large");
  const runPassword = (address: string) =>
    new Promise<number | null>((resolve) => {
      const p = spawn(
        process.execPath,
        [
          "--import",
          import.meta.resolve("tsx"),
          join(process.cwd(), "server/set-password.ts"),
          address,
        ],
        { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"] },
      );
      assert.ok(p.stdin);
      p.stdin.end("New-password-123\n");
      p.on("exit", resolve);
    });
  assert.equal(await runPassword("missing@example.test"), 1);
  assert.equal(await runPassword(email), 0);
  assert.equal((await post("/api/auth/sign-in/email", { email, password })).status, 401);
  const login = await post("/api/auth/sign-in/email", { email, password: "New-password-123" });
  assert.equal(login.status, 200);
  cookie = login.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  const secret = readFileSync(join(dir, "data/auth-secret"), "utf8");
  assert.equal(statSync(join(dir, "data/auth-secret")).mode & 0o777, 0o600);
  for (let i = 0; i < 16; i++)
    await post(
      "/api/auth/sign-in/email",
      { email, password: "wrong" },
      { "cf-connecting-ip": `192.0.2.${i}`, "x-forwarded-for": `192.0.2.${i}` },
    );
  assert.equal(
    (
      await post(
        "/api/auth/sign-in/email",
        { email, password: "wrong" },
        { "cf-connecting-ip": "192.0.2.99" },
      )
    ).status,
    429,
  );
  await stop();
  await start(true);
  assert.equal(readFileSync(join(dir, "data/auth-secret"), "utf8"), secret);
  assert.equal((await fetch(origin + "/api/me", { headers: { cookie } })).status, 200);
  for (let i = 0; i < 20; i++)
    assert.notEqual(
      (
        await post(
          "/api/auth/sign-in/email",
          { email, password: "wrong" },
          { "x-forwarded-for": `198.51.100.${i + 1}, 192.0.2.1` },
        )
      ).status,
      429,
    );
  assert.equal(
    (
      await post(
        "/api/auth/sign-in/email",
        { email, password: "wrong" },
        { "x-forwarded-for": "198.51.100.55, 192.0.2.1" },
      )
    ).status,
    429,
  );
  assert.notEqual(
    (
      await post(
        "/api/auth/sign-in/email",
        { email, password: "wrong" },
        { "x-forwarded-for": "198.51.100.55, 192.0.2.2" },
      )
    ).status,
    429,
  );
  await stop();
});

test("missing APP_ORIGIN exits clearly", async () => {
  const { spawnSync } = await import("node:child_process");
  const env = { ...process.env };
  delete env.APP_ORIGIN;
  const result = spawnSync(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), "server/index.ts"],
    { env, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^Set APP_ORIGIN to the address people open[^\n]*\n$/);
});
