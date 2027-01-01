import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installTools } from "../web/src/landing/install";

const script = readFileSync(new URL("../docs/landing/script.md", import.meta.url), "utf8");
test("installation sentences and copy blocks match the script", () => {
  assert.equal(installTools().length, 6);
  for (const [index, tool] of installTools().entries()) {
    const section = script.split(`### 3.${index + 1} `)[1]?.split(/\n### 3\.|\n---/)[0];
    assert.ok(section, `missing section 3.${index + 1}`);
    const sentence = section.match(/\*\*Sentence:\*\* (.+)/)?.[1];
    const copy = section.match(/\*\*Copy block:\*\*\s*```\s*\n([\s\S]*?)\n```/)?.[1];
    assert.ok(sentence && copy);
    assert.equal(tool.sentence.replaceAll("`", ""), sentence.replaceAll("`", ""));
    assert.equal(tool.copy.trim(), copy.trim());
    const steps = section.match(/\*\*Steps under the button:\*\*\n((?:\d+\. .+\n?)+)/)?.[1];
    assert.deepEqual(
      tool.steps ?? [],
      steps
        ? steps
            .trim()
            .split("\n")
            .map((line) => line.replace(/^\d+\. /, ""))
        : [],
    );
    const after = section.match(/\*\*Under the button:\*\* (.+)/)?.[1];
    assert.equal(tool.after, after);
    for (const url of tool.copy.match(/https?:\/\/[^\s]+/g) ?? [])
      assert.equal(url, "https://bagaj.io/mcp");
  }
});
test("ChatGPT setup explains how to refresh an older connection", async () => {
  const { setupPrompt } = await import("../web/src/landing/install");
  const chatgpt = installTools().find((tool) => tool.id === "chatgpt");
  assert.ok(chatgpt);
  const guidance =
    "If you connected Bagaj before 30 December 2026, open Bagaj's plugin settings in ChatGPT, select Refresh tools, then start a new chat.";
  assert.ok(chatgpt.steps?.includes(guidance));
  assert.ok(setupPrompt().includes(guidance));
});
test("the setup prompt carries every tool's copy block", async () => {
  const { setupPrompt } = await import("../web/src/landing/install");
  for (const tool of installTools())
    assert.ok(setupPrompt().includes(tool.copy.replaceAll("\n", ", ")), tool.name);
});
