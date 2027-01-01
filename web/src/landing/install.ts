export type InstallTool = {
  id: string;
  name: string;
  logo: string;
  sentence: string;
  copy: string;
  steps?: string[];
  after?: string;
};
export const installTools = (origin = "https://bagaj.io"): InstallTool[] => [
  {
    id: "claude",
    name: "Claude",
    logo: "claude",
    sentence: "Add Bagaj as a custom connector, then sign in.",
    copy: `Name: Bagaj\nURL: ${origin}/mcp`,
    steps: [
      "claude.ai → Customize → Connectors → + Add → Add custom connector.",
      "Paste the name and URL, click Continue, then Add.",
      "Click Connect, sign in to Bagaj and approve.",
      "In a new chat, open + → Connectors and check Bagaj is on.",
    ],
  },
  {
    id: "claude-code",
    name: "Claude Code",
    logo: "claude",
    sentence: "One command adds Bagaj. Then sign in from `/mcp`.",
    copy: `claude mcp add --transport http bagaj ${origin}/mcp`,
    after: "Open Claude Code, run `/mcp`, choose bagaj and sign in.",
  },
  {
    id: "codex",
    name: "Codex",
    logo: "codex",
    sentence: "One command adds Bagaj and opens the sign-in.",
    copy: `codex mcp add bagaj --url ${origin}/mcp`,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    logo: "openai",
    sentence:
      "Add Bagaj as a plugin in ChatGPT on the web. Business, Enterprise and Edu workspaces can save skills and checks; other plans can read your skills.",
    copy: `Name: Bagaj\nMCP server URL: ${origin}/mcp\nAuthentication: OAuth`,
    steps: [
      "chatgpt.com → Plugins → + → Add custom MCP server.",
      "Paste the name and URL, choose OAuth, tick I understand and want to continue.",
      "Click Create as a plugin, sign in to Bagaj and approve.",
      `Where your plan cannot write, edit your skills on ${new URL(origin).host}. ChatGPT reads the updated version next time.`,
      "If you connected Bagaj before 30 December 2026, open Bagaj's plugin settings in ChatGPT, select Refresh tools, then start a new chat.",
    ],
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    logo: "gemini",
    sentence: "One command adds Bagaj to Gemini CLI.",
    copy: `gemini mcp add --scope user --transport http bagaj ${origin}/mcp`,
    after: "Start `gemini`, run `/mcp auth bagaj` and sign in.",
  },
  {
    id: "copilot",
    name: "GitHub Copilot",
    logo: "copilot",
    sentence: "One command adds Bagaj to Copilot CLI.",
    copy: `copilot mcp add --transport http bagaj ${origin}/mcp`,
    after: "Start `copilot`, run `/mcp auth bagaj` and sign in.",
  },
];
const line = (text: string) => text.replaceAll("`", "");
export const setupPrompt = (origin = "https://bagaj.io") =>
  [
    `Set up Bagaj for me. Bagaj is a remote MCP server (${origin}/mcp, OAuth sign-in) that keeps my skills: how I want each task done.`,
    "",
    "If you can run commands on my computer, add it yourself with the command for your tool, then help me sign in:",
    ...installTools(origin)
      .filter((t) => !t.steps)
      .map((t) => `- ${t.name}: ${t.copy}${t.after ? ` (then: ${line(t.after)})` : ""}`),
    "",
    "If you can't, guide me one step at a time and wait for me after each step:",
    ...installTools(origin)
      .filter((t) => t.steps)
      .map(
        (t) => `- ${t.name}: ${t.copy.replaceAll("\n", ", ")}. ${(t.steps as string[]).join(" ")}`,
      ),
    "",
    "Once Bagaj is connected, ask me how I do a task I often give you and save it as a skill in Bagaj.",
  ].join("\n");
