import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { fixture, origin } from "./helpers";
import worker from "../worker/index";
import { makeServer } from "../worker/mcp";

type Result = {
  user: { id: string };
  characters: number;
  image: number;
  skills: { image: number | null }[];
  skill: { image: number | null; version: number; updatedAt: number };
  versions: unknown[];
};

const path = "/api/skills/alpha/image";
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Uint8Array.from([255, 216, 255, 1]);
const webp = new TextEncoder().encode("RIFF1234WEBP");
const content = "---\nname: alpha\ndescription: A task\n---\nHello\n";

test("image bytes, validation, isolation and lifecycle", async (t) => {
  const f = await fixture(t),
    a = await f.account("image-a@example.test"),
    b = await f.account("image-b@example.test");
  const raw = (
    method: string,
    bytes?: Uint8Array,
    cookie?: string,
    extra: Record<string, string> = {},
  ) =>
    worker.fetch(
      new Request(origin + path, {
        method,
        headers: { origin, ...(cookie ? { cookie } : {}), "content-type": "text/html", ...extra },
        ...(bytes ? { body: new Blob([Uint8Array.from(bytes).buffer]) } : {}),
      }),
      f.env,
    );
  for (const method of ["GET", "PUT", "DELETE"])
    assert.equal((await raw(method, method === "PUT" ? png : undefined)).status, 401);
  await f.call("/api/skills/alpha", "PUT", { content }, a);
  for (const method of ["GET", "PUT", "DELETE"])
    assert.equal((await raw(method, method === "PUT" ? png : undefined, b)).status, 404);
  assert.equal((await raw("PUT", png, a, { origin: "https://foreign.example" })).status, 403);
  const before = (await (await f.call("/api/skills/alpha", "GET", undefined, a)).json()) as Result;
  const usage = (await (await f.call("/api/usage", "GET", undefined, a)).json()) as Result;
  let previous = 0;
  for (const [bytes, type] of [
    [png, "image/png"],
    [jpeg, "image/jpeg"],
    [webp, "image/webp"],
  ] as const) {
    await new Promise((resolve) => setTimeout(resolve, 3));
    const saved = await raw("PUT", bytes, a);
    assert.equal(saved.status, 200, await saved.clone().text());
    const stamp = ((await saved.json()) as Result).image;
    assert.ok(stamp > previous);
    previous = stamp;
    const response = await raw("GET", undefined, a);
    assert.equal(response.headers.get("content-type"), type);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
    assert.equal(
      ((await (await f.call("/api/skills", "GET", undefined, a)).json()) as Result).skills[0].image,
      stamp,
    );
    assert.equal(
      ((await (await f.call("/api/skills/alpha", "GET", undefined, a)).json()) as Result).skill
        .image,
      stamp,
    );
  }
  for (const value of ["<svg></svg>", "GIF89a", "<html></html>", ""])
    assert.equal((await raw("PUT", new TextEncoder().encode(value), a)).status, 400);
  const large = new Uint8Array(102401);
  large.set(png);
  assert.equal((await raw("PUT", large.subarray(0, 102400), a)).status, 200);
  assert.equal((await raw("PUT", large, a)).status, 413);
  assert.equal((await raw("PUT", png, a, { "content-length": "102401" })).status, 413);
  const after = (await (await f.call("/api/skills/alpha", "GET", undefined, a)).json()) as Result;
  assert.equal(after.skill.version, before.skill.version);
  assert.equal(after.skill.updatedAt, before.skill.updatedAt);
  assert.equal(
    ((await (await f.call("/api/skills/alpha/versions", "GET", undefined, a)).json()) as Result)
      .versions.length,
    1,
  );
  assert.equal(
    ((await (await f.call("/api/usage", "GET", undefined, a)).json()) as Result).characters,
    usage.characters,
  );
  await f.call("/api/skills/alpha", "PUT", { content }, b);
  assert.equal((await raw("GET", undefined, b)).status, 404);
  assert.equal((await raw("DELETE", undefined, b)).status, 200);
  assert.equal((await raw("PUT", jpeg, b)).status, 200);
  assert.deepEqual(
    new Uint8Array(await (await raw("GET", undefined, a)).arrayBuffer()),
    large.subarray(0, 102400),
  );
  assert.deepEqual(new Uint8Array(await (await raw("GET", undefined, b)).arrayBuffer()), jpeg);
  const id = ((await (await f.call("/api/me", "GET", undefined, a)).json()) as Result).user.id;
  const server = makeServer(f.env, id),
    client = new Client({ name: "test", version: "1" });
  const [x, y] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(x), client.connect(y)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  for (const [name, args] of [
    ["get_skill", { name: "alpha" }],
    ["list_skills", {}],
  ] as const) {
    const result = await client.callTool({ name, arguments: args });
    assert.doesNotMatch(JSON.stringify(result.structuredContent), /"image"\s*:/);
  }
  assert.equal((await raw("DELETE", undefined, a)).status, 200);
  assert.equal((await raw("GET", undefined, a)).status, 404);
  assert.equal(
    ((await (await f.call("/api/skills/alpha", "GET", undefined, a)).json()) as Result).skill.image,
    null,
  );
  assert.equal((await raw("DELETE", undefined, a)).status, 200);
  await f.call("/api/skills/alpha", "DELETE", undefined, b);
  const count = await f.DB.prepare("SELECT COUNT(*) AS n FROM skill_images").first<{ n: number }>();
  assert.ok(count);
  assert.equal(count.n, 0);
});
