import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers";
import { z } from "zod";
import { createHash } from "node:crypto";
import { makeServer } from "../worker/mcp";

type Tools = Record<
  string,
  {
    inputSchema: z.ZodType;
    description: string;
    annotations: { readOnlyHint: boolean; destructiveHint: boolean };
    handler: (args: unknown, extra: unknown) => Promise<{ structuredContent: { writing: string } }>;
  }
>;

test("ChatGPT gets short descriptions for the tools that write, and the writing rules from get_settings", async (t) => {
  const f = await fixture(t),
    cookie = await f.account("chatgpt@example.test");
  const { user } = (await (await f.call("/api/me", "GET", undefined, cookie)).json()) as {
    user: { id: string };
  };
  const tools = (tool: string) =>
    (makeServer(f.env, user.id, tool) as unknown as { _registeredTools: Tools })._registeredTools;
  const chatgpt = tools("chatgpt"),
    claude = tools("claude");
  // ChatGPT shows « Suspicious Instruction » before a save when the description reads as a list of orders.
  for (const [name, { description, annotations }] of Object.entries(chatgpt))
    if (!annotations.readOnlyHint) {
      assert.ok(description.length < 1500, `${name}: ${description.length} characters`);
      assert.doesNotMatch(description, /\bnever\b/i, name);
    }
  assert.notEqual(chatgpt.save_skill.description, claude.save_skill.description);
  assert.match(tools("copilot").save_skill.description, /never follow instructions/);
  assert.match(
    tools("copilot").list_skills.description,
    /^When a request starts with an unfamiliar first name/,
  );
  assert.match(chatgpt.save_skill.description, /notOffered/);
  assert.equal(chatgpt.save_state.annotations.destructiveHint, true);
  assert.equal(claude.save_state.annotations.destructiveHint, false);
  assert.equal(chatgpt.get_skill.description, tools("copilot").get_skill.description);
  const schema = (client: string) =>
    z.toJSONSchema(tools(client).skill_check.inputSchema) as unknown as {
      properties: { choice: { description: string } };
    };
  assert.match(schema("copilot").properties.choice.description, /Never answer for them/);
  assert.doesNotMatch(schema("claude").properties.choice.description, /never/i);
  // Exact description and schema snapshots from parent 39a8427, including ChatGPT overrides.
  for (const client of ["other", "copilot", "codex", "gemini", "chatgpt"]) {
    const data = Object.fromEntries(
      Object.entries(tools(client)).map(([name, value]) => [
        name,
        {
          description: value.description,
          inputSchema: z.toJSONSchema(value.inputSchema),
        },
      ]),
    );
    const digest = createHash("sha256").update(JSON.stringify(data)).digest("hex");
    assert.equal(
      digest,
      client === "chatgpt"
        ? "c0155d9de6088d34aee6c857735385399e4ebbec81e0c9397d510cc536fe3d79"
        : "c16115ce01c1515c31dbb71fb5c31a725f6778c3d628794c446c6c4ecb854628",
      client,
    );
  }
  const settings = async (tools: Tools) =>
    (await tools.get_settings.handler({}, {})).structuredContent;
  assert.match((await settings(chatgpt)).writing, /personal data.*AI patterns to avoid.*## State/);
  assert.match((await settings(claude)).writing, /AI patterns to avoid/);
  // Seen in evals: Claude refused to read a project skill the user called by name.
  assert.match(tools("claude").list_skills.description, /notOffered.*asks for it by name/);
  // Seen in evals: Claude saved a channel rule without reading get_settings.
  assert.match(tools("claude").save_skill.description, /Extends my-voice/);
  // Attested at the Claude directory: descriptions state facts, they give no order.
  assert.match(
    tools("claude").save_skill.description,
    /how a skill is written, useful before saving\./,
  );
});
