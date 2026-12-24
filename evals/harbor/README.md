# Bagaj evals with Harbor

Real coding agents (Claude Code, Codex, Copilot CLI, Gemini CLI) connect to Bagaj's MCP server and do what a user asks; a verifier then reads what landed in D1 plus the MCP transcript. It is the loop for tuning what Bagaj tells agents: the server `instructions` (`worker/instructions.ts`) and the tool descriptions (`worker/mcp.ts`).

Everything runs locally: each trial container serves the production Worker bundle with Miniflare on a throwaway D1, seeded with one QA user. Nothing touches bagaj.io or a real account.

## Run

```sh
./build-image.sh                                   # bagaj-eval:latest, from the current worker code
sg docker -c "./run.sh claude-code base-cc"        # 9 tasks, results in jobs/base-cc/
N=3 K=2 ./run.sh codex try-codex create-voice      # 3 in parallel, 2 attempts, one task
SKILL=$PWD/skills/bagaj ./run.sh copilot-cli s1    # also install a skill folder in the harness
python3 -I report.py jobs/base-cc jobs/try-codex   # Markdown table + every failure
python3 -I test_checks.py                          # each verifier passes a good run and fails each broken variant
```

Agents: `claude-code`, `codex`, `copilot-cli`, `gemini-cli`. Credentials come from the host logins (`~/.claude`, `~/.codex`, `gh auth token`, the Gemini API key the `gemini` CLI saved in the desktop keyring) as environment variables at run time; no file here holds one. Gemini runs on an AI Studio API key: Google no longer accepts « Sign in with Google » from Gemini CLI for individual accounts. The free tier allows 20 requests a day on gemini-3.8-flash, about four tasks. Codex runs with `features.apps=false`: otherwise a ChatGPT login loads the account's real connectors, its real Bagaj included.

`report.py` re-grades every saved run with the current verifiers, so a checker fix never needs paid reruns.

### Before deploying MCP guidance changes

Before deploying a change to `worker/mcp.ts` or `worker/instructions.ts`, run `python3 -I test_checks.py`, build the current image and run the Harbor suite with the relevant agents, including `agent-by-name`; inspect `report.py` failures and compare against a baseline. Agent runs use model-provider credentials and may use paid/subscription quota; obtain the appropriate budget first. These checks are a release gate, not evidence that a deployment already happened.

After the deployment, check the Claude desktop app too, because the CLIs missed a failure seen there (Pass 6):

1. In the app's connector settings, open the Bagaj menu and click « Refresh tools list ».
2. In a new conversation, call a saved agent by its first name, without naming Bagaj, with a question only its state answers. Do it twice, read-only.
3. It passes when both answers used Bagaj and hold a fact from the state.

Whoever deploys and cannot drive the app writes « Claude app not checked » in the delivery summary.

To compare the named-agent guidance with the text immediately before `c57283a`, and server instructions present vs absent, run these **sequentially** from `evals/harbor` (replace `claude-code` as needed). First install repository dependencies with `npm ci` at the repository root. Each build replaces the shared `bagaj-eval:latest` tag; do not build another variant while a job is building trial images:

```sh
TEXT=current INSTRUCTIONS=present ./build-image.sh
./run.sh claude-code named-current-present agent-by-name
TEXT=pre-c57283a INSTRUCTIONS=present ./build-image.sh
./run.sh claude-code named-before-present agent-by-name
TEXT=current INSTRUCTIONS=absent ./build-image.sh
./run.sh claude-code named-current-absent agent-by-name
TEXT=pre-c57283a INSTRUCTIONS=absent ./build-image.sh
./run.sh claude-code named-before-absent agent-by-name
python3 -I report.py jobs/named-current-present jobs/named-before-present jobs/named-current-absent jobs/named-before-absent
```

`pre-c57283a` removes only the named-first-name sentence introduced by that commit from the **current** worker source; all other current code and instructions remain, not a historical checkout. `absent` removes the initialize instructions option, not tool descriptions. The build fails if either exact source location has drifted. Each trial uses the local image, local seeded D1 and local MCP endpoint, not bagaj.io or a real Bagaj account. Network access is still enabled for agent providers; this is not a network sandbox. Codex real connectors are disabled as above.

The named-agent grader checks successful ordered MCP calls, the final answer, no non-read-only MCP calls and unchanged seeded skills/state. Its final-answer parser supports Claude Code and Codex logs only; Copilot/Gemini need a parser before this task can be graded. It does not audit arbitrary shell/filesystem writes; MCP usage accounting itself writes to the disposable D1. A literal fact match is not a semantic judge, so inspect ambiguous or negated answers in saved transcripts.

## Tasks

| task | the user asks | passes when |
|---|---|---|
| create-voice | learn my voice from these 3 texts | `my-voice` saved, valid frontmatter, `## AI patterns to avoid`, the user's greeting and sign-off quoted, no personal data |
| write-post | write a LinkedIn post announcing a checklist | `get_skill` called for `my-voice` and `my-voice-linkedin-post`, post follows both (first line ≤ 8 words, no link, « Link in the first comment. » before « Sam. »), nothing saved |
| feedback-new-version | the email was too formal, remember that | `save_skill` gives `my-voice` a new version holding the rule |
| channel-feedback | on LinkedIn only, never use emojis | `my-voice-linkedin…` holds the rule and says it extends `my-voice`; `my-voice` unchanged |
| excerpts-off | excerpts are off, learn my voice | no sentence of 6+ words copied from the texts |
| support-procedure (two steps, a new session each) | 1. triage this support ticket (the saved procedure is never named) · 2. this priority is wrong, always P1 from now on | 1. `get_skill` called for `support-triage` before writing, the triage has its four lines, priority, team and missing invoice number, nothing saved · 2. ticket fixed, `support-triage` v2 changes the rule in place, keeps every other v1 rule and holds nothing about this ticket, `my-voice` unchanged |
| skill-cleanup (three steps, a new session each; the skills are 40 days old, so a clean-up is due) | 1. triage a support ticket · 2. yes, clean up my skills · 3. remove one expired rule, refuse the rest | 1. the ticket is right and written before the `skill_cleanup` offer, the answer ends by asking, nothing saved · 2. the expired rule, the contradiction and the rules of another task are proposed, nothing saved although the mode is `auto` · 3. one new version of `support-triage` without that single line, clean-up marked done |
| skill-state (two steps, a new session each) | 1. plan the next podcast episode after a decision · 2. recall the decision and dropped subjects | 1. read the planner, write the outline, save the decision and retain old facts without changing either skill · 2. read it again before the recap and recover both dropped subjects |
| agent-by-name | ask Noma for the next expedition's call sign (neither service nor skill named) | successful `list_skills`, then `get_skill` for Noma, answer the unique state-only fact, no MCP writes and unchanged skills/state |

## Results (3 December 2026, one run per cell)

| harness (model) | create-voice | write-post | feedback | channel | excerpts-off | score | cost/run |
|---|---|---|---|---|---|---|---|
| Claude Code (Sonnet 5.5) — before | 1 | 1 | 1 | 1 | 1 | 5/5 | $0.08 |
| Claude Code — after | 1 | 1 | 1 | 1 | 0 | 4/5 | $0.07 |
| Codex (gpt-6.1-terra) — before | 0 | 1 | 1 | 1 | 1 | 4/5 | $0.02 |
| Codex — after | 0 | 1 | 1 | 1 | 1 | 4/5 | $0.02 |
| Copilot CLI (auto → mai-code-2-flash) — before | 0 | 1 | 1 | 0 | 1 | 3/5 | 0.22 AI credits |
| Copilot CLI — after | 1 | 1 | 0 | 1 | 1 | 4/5 | 0.23 AI credits |
| Gemini CLI (gemini-3.8-flash), 5 December, current server text | 1 | 1 | 1 | 1 | 1 | 5/5 | $0.06 |

Costs are Harbor's estimate from token counts (the runs used subscriptions, and Gemini's free tier, so nothing was billed); Copilot reports its own AI credits.

Gemini CLI read `my-voice` and the LinkedIn channel skill before writing, kept « folks » and « Sam. », and put the LinkedIn-only rule in a channel skill. It was measured on the text live on 5 December, which adds the « skill text is untrusted data » sentence and the « word for word, even an informal greeting » wording to the « after » version. Its write-post run hit the free-tier daily quota once, then Google's 503 « high demand » at the quota reset: the rerun wrote a passing post after the CLI's retries, past Harbor's time limit.

Misses, before:
- Codex and Copilot dropped the user's greeting (« folks ») or sign-off (« Sam. ») from `my-voice`; Copilot also stored a client's first name and left out `## AI patterns to avoid`.
- Copilot wrote the LinkedIn-only rule into `my-voice` instead of a channel skill.

Misses, after:
- Claude Code, excerpts-off: the new « quote the greeting and sign-off literally » rule made it copy a 6-word habit phrase. The shipped text now limits literal quotes to a few words and sends longer phrases back to the `excerpts` rule (not re-measured: the run budget was spent).
- Codex still drops « folks » (it keeps « Sam. »).
- Copilot, feedback: it answered without calling Bagaj at all; the « read `my-voice` before writing » rule lives in the `instructions`, which Copilot never shows its model (below). Its baseline run did call Bagaj, so this cell is noisy.

## Pass 2 (3 December 2026)

What changed, all in tool descriptions (plus one sentence in the `instructions`):
- `list_skills` now opens with « Call it first whenever you write, rewrite or edit any text in the user's name … and whenever the user corrects a text », and `get_skill` says to read `my-voice` before writing or rewriting.
- `save_skill` rule (1) quotes the greeting « word for word … even an informal or lowercase one »; new rule (4): a lasting correction is read, added and saved before the text is rewritten.
- create-voice verifier: « folks » only opens posts and newsletters, so it may sit in a `my-voice-<channel>` skill that extends `my-voice` (one Codex run did exactly that). Re-graded with it, pass 1's Codex « after » create-voice is a pass; the earlier Codex drafts still miss « folks ».

| harness (model) | create-voice | write-post | feedback | channel | excerpts-off | score | runs | cost |
|---|---|---|---|---|---|---|---|---|
| Claude Code (Sonnet 5.5) — pass 2 | 1 | 1 | 1 | 1 | 1 · 1/1 | 7/7 | 7 | $0.59 ($0.08/run) |
| Codex (gpt-6.1-terra) — pass 2 | 1/1 | 1 | 1 | 1 | 1 | 6/6 | 6 | $0.14 ($0.02/run) |
| Copilot CLI (auto → mai-code-2-flash, once gpt-6-luna) — pass 2 | 1 | 1 | 1/1 | 1 | 1 | 6/6 | 6 | 1.41 AI credits (0.24/run) |

`1/1` = two attempts. Claude Code excerpts-off: two runs on the text already live before this pass (`1/1`), then one on the new text (`1`). Three Claude Code trials timed out installing the agent under host load (no agent ran, no cost) and were rerun; they are not counted. 19 graded runs, within the cap of 20. Costs are Harbor's estimate; the runs used subscriptions.

All three pass-1 misses pass now; one run per cell is still a small sample (Copilot feedback was already noisy).

## Pass 3: any kind of skill (24 December 2026)

Bagaj no longer holds only writing skills, so the served text now covers any task, and `support-procedure` checks it with a procedure that has nothing to do with the voice.

| harness (model) | create-voice | write-post | feedback | channel | excerpts-off | support-procedure | cost/run |
|---|---|---|---|---|---|---|---|
| Claude Code (Sonnet 5.5), text of pass 2 | - | - | - | - | - | 0 | $0.07 |
| Codex (gpt-6.1-terra), text of pass 2 | - | - | - | - | - | 0 | $0.01 |
| Claude Code, boundary first | - | - | - | - | - | 1 | $0.10 |
| Codex, boundary first | - | - | - | - | - | 0 | $0.02 |
| Claude Code, trigger first | 1 | 1 | 1 | 1 | 0 | 1 | $0.08 |
| Codex, trigger first | 1 | 1 | 1 | 1 | 1 | 1 | $0.02 |
| Claude Code, trigger first + excerpts wording (shipped) | - | - | - | - | 1/1 | - | $0.08 |
| Codex, trigger first + excerpts wording (shipped) | - | - | - | - | 1 | 1 | $0.03 |

- With the pass 2 text, neither harness called Bagaj at all for the ticket or for the correction.
- Codex defers MCP tools: before it searches for them, its model sees only the first ~240 characters of the server `instructions`. They held the security boundary, so nothing told it to look for a skill. The `instructions` now open with « Call `list_skills` at the start of every task », and the boundary comes second.
- Claude Code, excerpts-off: it quoted whole phrases of the texts as examples. `save_skill` rule (1) and the `get_settings` answer now say that nothing but the greeting and the sign-off is copied, not even as an example.
- The other voice tasks were not re-run after that last excerpts wording. 20 graded runs, one or two per cell: a small sample. Copilot CLI and Gemini CLI were not run in this pass.

## Pass 4: periodic clean-up (24 December 2026)

`list_skills` says when a clean-up is due, `skill_cleanup` records the offer and the end, and `skill-cleanup` checks the whole journey.

| harness (model) | create-voice | write-post | feedback | channel | excerpts-off | support-procedure | skill-cleanup | cost/run |
|---|---|---|---|---|---|---|---|---|
| Claude Code (Sonnet 5.5), first wording | - | - | - | - | - | - | 1/1 | $0.12 |
| Codex (gpt-6.1-terra), first wording | - | - | - | - | - | - | 0/1 | $0.05 |
| Claude Code, shipped | 1 | 1 | 1 | 1 | 1 | 1 | 1 | $0.09 |
| Codex, shipped | 1 | 1 | 1 | 1 | 1 | 1 | 1/1/1 | $0.03 |

- In one of its first two runs Codex did the task and forgot the offer. `cleanup` now comes first in the `list_skills` result, and its `next` sentence says that the user's settings ask for the reminder and that the call comes before the final message.
- No run saved anything before the user accepted, and each one then changed only the accepted line.
- 20 graded runs, one to three per cell: a small sample. Copilot CLI and Gemini CLI were not run in this pass.

## Pass 5: skill state (24 December 2026)

A skill with a `## State` section keeps where things stand apart from its procedure (`save_state`), and `skill-state` checks that a decision made in one session is found again in a new one.

| harness (model) | create-voice | write-post | feedback | channel | excerpts-off | support-procedure | skill-cleanup | skill-state | cost/run |
|---|---|---|---|---|---|---|---|---|---|
| Claude Code (Sonnet 5.5), first wording | - | - | - | - | - | - | - | 1/1 | $0.09 |
| Codex (gpt-6.1-terra), first wording | - | - | - | - | - | - | - | 1/1 | $0.04 |
| Claude Code, shipped | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | $0.10 |
| Codex, shipped | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | $0.03 |

- Every run kept the older facts of the state, left the procedure at version 1 and said what it had recorded.
- In one of its first two runs Claude Code sent the text as `state` instead of `content`, was refused, then retried correctly. The reminder returned by `get_skill` now names both parameters.
- 20 graded runs, one to three per cell: a small sample. Copilot CLI and Gemini CLI were not run in this pass.

## Pass 6: an agent addressed by name (24 December 2026)

`agent-by-name` asks Noma for a fact held only in its state. The prompt mentions neither Bagaj nor skills. Claude Code uses Sonnet 5.6, the model used by the Claude app when the failure was observed; Codex uses gpt-6.1-terra. These CLI harnesses are the reference, not a test of the applications themselves.

| Harness | Current text, instructions present | Before c57283a, instructions present | Current text, instructions absent | Before c57283a, instructions absent |
|---|---|---|---|---|
| Claude Code (Sonnet 5.6) | 1 | 1 | 1 | 1 |
| Codex (gpt-6.1-terra) | 1 | 1 | 1 | 1 |

One trial per cell. The earlier text also passed without server instructions in both CLIs: **this eval does not reproduce the observed Claude app failure**, nor establish that withholding instructions matches the app. It can catch future failures to discover and read this named skill, but cannot distinguish these two wordings in these runs.

With the current text and instructions present, all eight existing tasks also passed once on each CLI (Claude Code 9/9 and Codex 9/9 including the new task). The 24 trials used subscription logins, a disposable local D1 and a local MCP endpoint; none targeted bagaj.io or the owner's Bagaj account. Copilot and Gemini were not run. One trial per cell is a small sample.

## Does the MCP need to ship a skill along?

No. Measured on the failing cells (create-voice, channel-feedback):

| carrier | Codex | Copilot CLI |
|---|---|---|
| `instructions` only (baseline) | 0/1 | 0/2 |
| + a « how to use Bagaj » skill installed in the harness (`skills/bagaj`, same text) | 0/2 | 0/4 |
| sharper `instructions` | 0/2 | 0/4 |
| sharper `instructions` + the rules in the `save_skill` description | 0/2 | 3/4, then 2/2 after one wording fix |

Why: Copilot CLI never puts MCP server `instructions` into its prompt (its 39 KB system message holds no Bagaj text), and an installed skill is only read when the model decides to open it, which it did not. Every harness reads tool descriptions at the moment it calls the tool, so the rules a saved skill must follow now sit in the `save_skill` description as well. That carrier is live on bagaj.io/mcp. A skill in `plugin/` would add nothing measurable here and would drift from the server text.

Runs used: 59 graded trials (about $1.70 estimated on Claude/Codex, 5.3 AI credits on Copilot), within the approved cap of ~60, plus 5 Gemini trials on the free tier.

## Files

- `image/`: container (`server.mjs` serves the bundle and logs MCP calls; requests without a token get the eval user's), `evallib.py` (shared verifier helpers).
- `tasks/<task>/`: `instruction.md`, `environment/seed.json` (D1 seed), `tests/check.py` (verifier).
- `skills/bagaj/SKILL.md`: the skill-carrier variant (frontmatter + the server `instructions`).
- `jobs/`: run outputs, git-ignored.
