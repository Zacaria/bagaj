import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";

test("OpenAI Apps challenge is exact and only exposed when configured", async (t) => {
  const f = await fixture(t);
  const path = "/.well-known/openai-apps-challenge";
  assert.equal((await f.call(path)).status, 404);
  f.env.OPENAI_APPS_CHALLENGE = "";
  assert.equal((await f.call(path)).status, 404);
  f.env.OPENAI_APPS_CHALLENGE = "synthetic-challenge-value";
  const response = await f.call(path);
  assert.equal(response.status, 200);
  const contentType = response.headers.get("content-type");
  assert.ok(contentType);
  assert.match(contentType, /^text\/plain/);
  assert.equal(await response.text(), "synthetic-challenge-value");
  const head = await f.call(path, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await f.call(path, "POST")).status, 404);
});
