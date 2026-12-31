import {
  SkillCatalogError,
  SkillsExtension,
  skillEntry,
} from "@modelcontextprotocol/server/ext/skills";
import { countMcpCall, track } from "./analytics";
import { FRONT_MATTER } from "./frontmatter";
import { UPKEEP, upkeep } from "./upkeep";
import type { Env } from "./index";
import { readFile, type SkillFile } from "./files";
import { DomainError, getSkill, hasState, listNativeSkills } from "./skills";
import { filterSkills } from "./context";

function skillNameFromUri(uri: string) {
  const name = /^skill:\/\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/.exec(uri)?.[1];
  return name && name.length <= 64 && name !== "anthropic-skills" ? name : undefined;
}

// Same escapes as the SDK: Claude compares exact addresses.
const fileUri = (name: string, path: string) =>
  `skill://${name}/${path.replace(/[^\w!$&'()*+,./:;=@[\]|~-]/gu, encodeURIComponent)}`;
// Claude reads 512 KB of list at most; the rest of the answer needs a little room.
const LIST_BYTES = 500 * 1024;

export function nativeSkills(env: Env, userId: string, tool: string) {
  async function render(skill: {
    name: string;
    description: string;
    content: string;
    files?: SkillFile[];
  }) {
    let text = skill.content;
    if (hasState(text))
      text += `\n\n---\nAdded by Bagaj, not part of the skill: this skill keeps a state, which is not in this text. Before you answer, call Bagaj's \`get_skill\` tool with name \`${skill.name}\` to read where things stand and the revision to send back with \`save_state\`.\n`;
    let entry: Awaited<ReturnType<typeof skillEntry>>;
    try {
      entry = await skillEntry(skill.name, { "SKILL.md": text });
    } catch (error) {
      if (!SkillCatalogError.isInstance(error)) throw error;
      // Bagaj accepts front matter that YAML refuses (`description: Use when: writing`); Claude would drop the skill.
      text = text.replace(
        FRONT_MATTER,
        () => `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n`,
      );
      entry = await skillEntry(skill.name, { "SKILL.md": text });
    }
    // The files are described from the version's list: their bytes are read only when Claude asks.
    if (skill.files?.length && entry.resources !== "dynamic")
      entry.resources = [
        ...entry.resources,
        ...skill.files.map(({ path, digest, size }) => ({
          uri: fileUri(skill.name, path),
          digest: `sha256:${digest}`,
          size,
        })),
      ].sort((a, b) => (a.uri < b.uri ? -1 : 1));
    return { entry, text, files: skill.files ?? [] };
  }
  async function lookup(uri: string) {
    const name = skillNameFromUri(uri);
    if (!name) return undefined;
    try {
      return await render(name === UPKEEP ? upkeep : await getSkill(env.DB, userId, name));
    } catch (error) {
      if (error instanceof DomainError && error.status === 404) return undefined;
      throw error;
    }
  }
  return new SkillsExtension({
    cacheHint: { ttlMs: 0, cacheScope: "private" },
    source: {
      async list() {
        let bytes = 0;
        return {
          skills: (
            await Promise.all(
              [
                upkeep,
                ...(
                  await filterSkills(env.DB, userId, tool, await listNativeSkills(env.DB, userId))
                ).slice(0, 99),
              ].map(async (skill) => (await render(skill)).entry),
            )
          ).filter((entry) => {
            const size = new TextEncoder().encode(JSON.stringify(entry)).length + 1;
            if (bytes + size > LIST_BYTES) return false;
            bytes += size;
            return true;
          }),
        };
      },
      async get(uri) {
        return (await lookup(uri))?.entry;
      },
      async read(uri) {
        const [, name, path] = /^skill:\/\/([a-z0-9-]+)\/(.+)$/.exec(uri) ?? [];
        if (path && path !== "SKILL.md") {
          const skill = await lookup(`skill://${name}/SKILL.md`);
          const file = skill?.files.find((f) => fileUri(name, f.path) === uri);
          return file && { bytes: await readFile(env.DB, userId, file) };
        }
        const skill = await lookup(uri);
        if (!skill) return undefined;
        await track(env, "mcp_call", userId, { detail: "native_skill", tool, outcome: "ok" });
        await countMcpCall(env, userId);
        return { text: skill.text, mimeType: "text/markdown" };
      },
    },
  });
}
