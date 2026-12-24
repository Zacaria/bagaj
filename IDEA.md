Provide an agent as a service through an mcp, holding custom skills for entrepreneurs, ai users that don't have time to make their own agent.

Compatible with OpenAI Claude Gemini, the user connects through the mcp. The mcp's goal is to provide portable custom skills to the user. It also helps the agent to create those skills, prevents overfitting.

The main value is ease of use. setup the mcp, and your agent learns for what you ask, manages your skills, hones them, keeps them tidy, and is portable accross all the AI ecosystems.

The first use case is to train the agent on the user's writing style. So you'd input your writings in your agent, the agent creates and adjusts writing style and saves the skill in your backpack.
When the user wants the agent to write things in his name, the agent looks for appropriate skills and uses the on it holds in the backpack. Any feedback at this moment updates the skill.

The Business plan is free for Personal and paid for business. In any way, we need to ensure data privacy even if the skills have to try and not put private data on our infra.

Infra is Cloudfront and Railway if needed
UI / UX is shadcn and https://motion.dev/ to display nice UI animations
Stack is Node / React

## Decisions (grill, 2 December 2026)

1. **Backpack stores, the user's agent writes.** Backpack serves and saves skills through MCP; the user's own Claude/ChatGPT/Gemini does the writing. No model cost on our side; source texts and drafts stay in the user's chat.
2. **Skill updates from feedback: a setting, default auto.** In auto mode the agent shows the tool call and the diff it applies. Confirm-first mode is available.
3. **Skills are visible and versioned.** Markdown, readable in the agent's chat or in Backpack's UI, GitHub-like editor, full version history.
4. **Verbatim excerpts: a setting** (UI and MCP tools). Enforcement relies on clear instructions plus the terms of use: we are not responsible for the agent ignoring them; we never train on user data; skills are sent to the AI provider the user connects, under that provider's terms.
5. **Privacy level at launch:** encryption at rest + HTTPS, no training, honest disclaimer. Zero-knowledge (local MCP + browser decryption) later as an option. Business gets connectors or an on-prem licence.
6. **Skill shape:** one base "my voice" skill + channel skills ("LinkedIn post", "client email") created when feedback only applies to one context.
7. **Stage 1 objective (numbers proposed by Hermes):** by 31 January 2027, 10 people (Zacaria included) each have a "my voice" skill and have used it on at least 3 real texts they sent. Stage 2 (public launch, paid Business) targets set once stage 1 is reached.
8. **Big picture: portable skills for any harness ("dotskills").** "My voice" is only the first use case. Later: any skill (video editing, daily-life workflows) and the user's usual MCP servers (e.g. rtk, context-mode) follow them from one harness to another. Build stage 1 simply, without closing that door.
9. **Storage format = the open Agent Skills standard** (`SKILL.md` folders, agentskills.io), already read natively by Claude, Codex/ChatGPT and Gemini CLI. That keeps the dotskills path open for free. Installing MCP servers into a local harness will need a local CLI later; a remote MCP cannot write local config.
10. **Infra:** Cloudflare (Workers, D1, R2), not AWS CloudFront; Railway only if needed.
11. **ChatGPT:** stage 1 gives the full experience on Claude and the CLIs. Backpack is also published as a ChatGPT plugin as soon as possible, because a published plugin works on every ChatGPT plan, while private custom connectors are limited by plan. Until it is approved, ChatGPT users can update skills in the Backpack web UI.
12. **Public name: Bagaj, at bagaj.io.** The name carries the promise (what you know goes with you), not the format, so it survives a rename of « skills » by the platforms. « Bagage » in French also means the know-how you carry. The GitHub repo is `Zacaria/bagaj` (renamed from `backpack` on 12 December 2026); the Worker and the D1 database keep the internal name `backpack`, so existing connections on `backpack.chtatar-zacaria.workers.dev` keep working. Domain bought at Gandi (registrar) on 2 December 2026, DNS on Cloudflare Free.
13. **Plans.** Free for personal use: 25 skills and 150,000 characters. Plus at €4/month: 100 skills and 1,000,000 characters. Business: « Let's talk », under a separate agreement. Only the current version of each skill counts; history is free. The voice is only the first use case: a user who really adopts Bagaj is expected to hold about 10 skills.
14. **Open source + hosted offer (8 December 2026).** The code is published under AGPL-3.0; anyone may self-host it. bagaj.io remains the hosted offer. A commercial licence is sold to companies that do not want the AGPL obligations. Contributions require a contributor agreement so dual licensing stays possible.

## Decisions (grill, 24 December 2026)

15. **Two directions: teams, then agents.** Teams share skills between colleagues. Agents group the skills that run a whole functional domain, possibly with an image and a personality. Their exact shape is still open.
16. **Any kind of skill, not only writing.** The voice was the first use case and the launch message. The product, its MCP texts and its communication must now cover every type of skill.
17. **The team problem to solve** (seen in client teams). Skills are shared through a Git repository. Non-technical colleagues do not know Git, so each builds a skill for themselves, uses it for about three weeks, then pushes it as is. The shared skills end up inconsistent, too personal and never generalised, and nobody cleans them up. Bagaj must therefore do the cleaning, not only the sharing.
18. **By default, a person approves every change to a team skill.** Personal corrections stay personal. Sharing is a deliberate step: the contributor's own AI cleans the skill, compares it with the team's skills and proposes a change in plain sentences. By default it reaches colleagues only once someone approves it: the general level of mastery is too low to publish without a check. Publishing directly is a right given by access level (decision 20).
19. **Bagaj goes and finds the approver**, instead of leaving a queue nobody opens. How it picks and reaches that person is proposed, not settled: the skill's owner, or the team's creator for a new skill; by email and in the approver's own AI chat; passed to another colleague after 3 days without an answer.
20. **Direct publishing depends on the access level.** Proposed levels, not settled: *uses* (reads team skills, keeps a personal part), *proposes* (default for a new member), *publishes* (publishes without approval and approves others' proposals).
21. **A team skill can be split into a shared part and a personal part.** The shared part is the same for everyone; each colleague adds their own part on top, and their AI reads both. Everyone keeps working with their own rules at once, and good ones move to the shared part progressively, through decision 18. A team update never overwrites a personal part. Same idea as `my-voice` and its channel skills, which extend it. Proposed, not settled: on a contradiction the personal part wins, unless the team marked the rule as mandatory.
22. **Periodic skill clean-up, frequency set by the user.** From time to time the user's AI offers to tidy the skills: drop lessons that no longer apply, merge duplicates, settle contradictions, move a group of rules into its own skill. Nothing changes without the user's yes, even in `auto` update mode. Bagaj runs no model and cannot start a conversation, so it reports a due clean-up in the `list_skills` result and the AI asks at the end of the current task. It is not a separate skill: agents did not open the one tested in `evals/harbor`. Proposed defaults: every 30 days, or after 10 saved corrections; « not now » waits 7 days.
23. **One or two companies first, then the team features** (24 December 2026). The owner is not comfortable building and selling a team offer without a client. He writes to a first small team in early January 2027. Until one or two companies are in, product work goes to what serves one person: the periodic clean-up (decision 22) and, proposed, the marketing agent (decisions 24 and 25), with the owner as its first user.
24. **First two agent domains: marketing and client acquisition.** Marketing covers the communication plan, writing and replies. Acquisition is the riskier one: the owner does not know how to do it, so he can neither write its skills nor judge its advice. Proposed, not settled: marketing first, built from skills corrected by use; acquisition second, starting from the skills of someone who has done it. An agent is therefore also a way to receive know-how one does not have, which makes sharing agents matter as much as creating them.
25. **An agent answers when spoken to.** First version: a name, an image, a personality and a group of skills, served by Bagaj and run by the user's own AI. It does not watch accounts or work alone, so Bagaj still runs no model (decision 1).
26. **Companies host their own data.** They install Bagaj on their side and pay a licence; HaveSomeCode does not host company data. No EU-pinned database is planned for bagaj.io: the owner does not have the means to take on that compliance. Installing in the company's own Cloudflare account is already covered by `docs/self-host.md`. Installing on the company's own servers is not built; proposed, not settled: start it when a client asks. Limits to state plainly: wherever Bagaj is installed, the skills are still sent to the AI provider the company uses; Claude and ChatGPT must be able to reach the server, over the internet or through their MCP tunnels (Claude Enterprise; OpenAI Secure MCP Tunnel). The AGPL lets a company install the open code for free, so the licence sells the team features (decision 27).
27. **Team features are paid, under a commercial licence, even when the company hosts Bagaj itself.** Sharing, approval, access levels and shared agents. Bagaj stays free and open (AGPL) for one person. Proposed, not settled: the first two companies try it free of charge, with the price agreed before the trial starts.

## Roadmap (not validated, no work started)

- **Open core for Business:** team features (shared brand voice, SSO, admin) in an `ee/` folder under a commercial licence, built when a real team asks for them.
- **Company brain (idea):** team memory (facts, decisions, clients) next to team skills, using Hindsight (MIT, needs a Postgres server, so Railway rather than Workers). Bagaj holds *how we write and work*; Hindsight would hold *what the company knows*.

## Platform facts (checked 2 December 2026)

- Claude: custom remote MCP connectors on web, desktop and mobile.
- ChatGPT: custom MCP on the web only; full read/write for Business/Enterprise/Edu, read/fetch only for Pro, Plus unclear, not on mobile.
- Gemini app: custom MCP apps only for personal accounts in the US, in English. Gemini CLI supports MCP anywhere.
