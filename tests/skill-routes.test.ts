import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchRoutes } from "react-router";

test("a skill named new opens its detail page instead of the creation form", () => {
  const app = readFileSync(new URL("../web/src/App.tsx", import.meta.url), "utf8");
  const routes = [...app.matchAll(/path="(\/skills\/[^"]+)"/g)].map(([, path]) => ({ path }));
  const detail = matchRoutes(routes, "/skills/new")?.[0];
  assert.equal(detail?.route.path, "/skills/:name");
  assert.equal(detail.params.name, "new");
  assert.match(app, /to="\/skills\/create\/new"/);
  assert.equal(matchRoutes(routes, "/skills/create/new")?.[0]?.route.path, "/skills/create/new");
});
