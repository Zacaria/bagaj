import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the app page loads the failure collector without blocking the app", () => {
  assert.match(
    read("index.html"),
    /<script type="module" async src="https:\/\/frictions\.havesomecode\.io\/f\.js\?p=bagaj">/,
  );
});
test("failure reports pass fixed words only", () => {
  const calls = [...read("web/src/App.tsx").matchAll(/window\.friction\?\.\((.+)\);/g)].map(
    (m) => m[1],
  );
  assert.deepEqual([...new Set(calls)].sort(), [
    '"404"',
    `"server", \`GET /api/me \${e.status}\``,
    '"step", "connecteur"',
    '"step", "connexion"',
    `"step", tool === "other" ? "connecteur" : \`connecteur-\${tool}\``,
  ]);
});
