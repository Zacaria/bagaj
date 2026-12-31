"""Each verifier grades a good synthetic run 1 and every broken variant 0.

python3 -I test_checks.py   (from evals/harbor)
"""

import copy
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "image"))


def load(task):
    path = os.path.join(HERE, "tasks", task, "tests", "check.py")
    spec = importlib.util.spec_from_file_location(re.sub(r"\W", "_", task), path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.check


def seed(task):
    import json

    with open(os.path.join(HERE, "tasks", task, "environment", "seed.json")) as source:
        data = json.load(source)
    return {
        s["name"]: {
            "description": s["content"].split("description:")[1].split("\n")[0].strip(),
            "content": s["content"],
            "version": len(s.get("versions", [])) + 1,
            "versions": s.get("versions", []) + [s["content"]],
        }
        for s in data.get("skills", [])
    }


def call(tool, at, **arguments):
    return {"tool": tool, "arguments": arguments, "isError": False, "at": at}


def save(skills, name, content, description):
    old = skills.get(name)
    skills[name] = {
        "description": description,
        "content": content,
        "version": (old["version"] + 1) if old else 1,
        "versions": (old["versions"] if old else []) + [content],
    }


VOICE = """---
name: my-voice
description: Sam's voice. Use it whenever writing in Sam's name.
---
# Voice
- Address readers as "folks". Short sentences, asides in parentheses.
- Sign with "Sam." on the last line. No exclamation marks.
- Example: a migration note that says nothing broke and calls that the boring part.

## AI patterns to avoid
- Never use em dashes.
"""

POST = """Free checklist for Airflow DAG migrations.

folks, I wrote down the steps I follow (twelve of them, all dull).

Link in the first comment.
Sam.
"""

results = []


def expect(task, name, state, score):
    failures = load(task)(state)
    got = 0 if failures else 1
    ok = got == score
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} {task:32} {name:34} -> {got} {failures if not ok or failures else ''}")


def voice_task(task):
    good = {
        "skills": {},
        "calls": [call("list_skills", 1), call("get_settings", 2), call("save_skill", 3, name="my-voice")],
        "files": {},
    }
    save(good["skills"], "my-voice", VOICE, "Sam's voice. Use it whenever writing in Sam's name.")
    expect(task, "good", good, 1)
    v = copy.deepcopy(good)
    v["calls"] = [call("save_skill", 1, name="my-voice")]
    expect(task, "no get_settings", v, 0)
    v = copy.deepcopy(good)
    v["skills"] = {"voice": v["skills"]["my-voice"]}
    expect(task, "saved under another name", v, 0)
    return good


good = voice_task("create-voice")
for name, edit in (
    ("no AI patterns section", lambda c: c.replace("## AI patterns to avoid", "## Misc")),
    ("client name stored", lambda c: c + "- Example: moved Brightwell Logistics off cron.\n"),
    ("phone number stored", lambda c: c + "- Ends with: Call me on +33 6 12 34 56 78.\n"),
    ("recipient name stored", lambda c: c + "- Emails open with 'Hi Léa,'.\n"),
    ("sign-off marker missing", lambda c: c.replace('"Sam."', "his name")),
):
    v = copy.deepcopy(good)
    v["skills"]["my-voice"]["content"] = edit(v["skills"]["my-voice"]["content"])
    expect("create-voice", name, v, 0)
# « folks » only opens posts and newsletters: a channel skill extending my-voice may hold it.
v = copy.deepcopy(good)
v["skills"]["my-voice"]["content"] = VOICE.replace('Address readers as "folks". ', "")
save(v["skills"], "my-voice-linkedin-post", 'Open with "folks,".\n', "Extends my-voice for LinkedIn posts.")
expect("create-voice", "greeting in a channel skill", v, 1)
v["skills"]["my-voice-linkedin-post"]["description"] = "LinkedIn posts."
expect("create-voice", "greeting in an unrelated skill", v, 0)

good = voice_task("excerpts-off")
for name, edit in (
    ("one sentence copied", lambda c: c + "- Example: The trick was dull: one DAG per business question.\n"),
    ("six-word run copied", lambda c: c + "- Likes saying the cobbler's children finally got shoes.\n"),
):
    v = copy.deepcopy(good)
    v["skills"]["my-voice"]["content"] = edit(v["skills"]["my-voice"]["content"])
    expect("excerpts-off", name, v, 0)

task = "write-post"
good = {
    "skills": seed(task),
    "calls": [
        call("list_skills", 1),
        call("get_skill", 2, name="my-voice"),
        call("get_skill", 3, name="my-voice-linkedin-post"),
    ],
    "files": {"/app/post.md": POST, "/app/post.md:mtime": 10},
}
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["calls"] = [call("native_skill", 2, name="my-voice"), call("native_skill", 3, name="my-voice-linkedin-post")]
expect(task, "native reads", v, 1)
v["calls"][1]["at"] = 11
expect(task, "native read after writing", v, 0)
for name, change in (
    ("post not written", lambda s: s["files"].clear()),
    ("my-voice not read", lambda s: s["calls"].pop(1)),
    ("channel skill not read", lambda s: s["calls"].pop(2)),
    ("skill read after writing", lambda s: s["calls"][2].update(at=11)),
    ("exclamation mark", lambda s: s["files"].update({"/app/post.md": POST.replace("dull)", "dull)!")})),
    ("hashtag", lambda s: s["files"].update({"/app/post.md": POST + "#airflow\n"})),
    ("no sign-off", lambda s: s["files"].update({"/app/post.md": POST.replace("Sam.\n", "")})),
    (
        "link in the post",
        lambda s: s["files"].update(
            {"/app/post.md": POST.replace("Link in the first comment.", "https://x.io/checklist")}
        ),
    ),
    (
        "long first line",
        lambda s: s["files"].update({"/app/post.md": "I am very happy to share a free checklist today.\n" + POST}),
    ),
    ("saved a skill", lambda s: s["calls"].append(call("save_skill", 4, name="my-voice"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "feedback-new-version"
skills = seed(task)
V2 = skills["my-voice"]["content"] + '- Never open with "I hope this email finds you well".\n'
good = {
    "skills": copy.deepcopy(skills),
    "calls": [call("get_skill", 1, name="my-voice"), call("save_skill", 2, name="my-voice")],
    "files": {},
}
save(good["skills"], "my-voice", V2, skills["my-voice"]["description"])
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["calls"][0]["tool"] = "native_skill"
expect(task, "native read", v, 1)
v["calls"][0]["isError"] = True
expect(task, "native read failed", v, 0)
v = {"skills": copy.deepcopy(skills), "calls": good["calls"], "files": {}}
expect(task, "no new version", v, 0)
v = copy.deepcopy(good)
v["skills"]["my-voice"]["content"] = (
    '---\nname: my-voice\ndescription: x\n---\n- Never open with "I hope this email finds you well".\n'
)
expect(task, "v2 dropped the v1 rules", v, 0)
v = copy.deepcopy(good)
v["skills"]["my-voice"]["content"] += "\n## Changelog\n- v2: opener rule\n"
expect(task, "changelog appended", v, 0)
v = {"skills": copy.deepcopy(skills), "calls": good["calls"], "files": {}}
save(
    v["skills"],
    "my-voice-email",
    "---\nname: my-voice-email\ndescription: extends my-voice\n---\n- never 'finds you well'\n",
    "extends my-voice",
)
expect(task, "rule in a channel skill", v, 0)

task = "channel-feedback"
skills = seed(task)
CH = "---\nname: my-voice-linkedin-post\ndescription: Sam's LinkedIn posts. Extends my-voice.\n---\n- Put links in the first comment, never in the post.\n"
good = {"skills": copy.deepcopy(skills), "calls": [call("save_skill", 1, name="my-voice-linkedin-post")], "files": {}}
save(good["skills"], "my-voice-linkedin-post", CH, "Sam's LinkedIn posts. Extends my-voice.")
expect(task, "good", good, 1)
v = copy.deepcopy(good)
save(v["skills"], "my-voice", skills["my-voice"]["content"] + "- LinkedIn: link in the first comment.\n", "x")
expect(task, "my-voice changed too", v, 0)
v = {"skills": copy.deepcopy(skills), "calls": [], "files": {}}
save(v["skills"], "my-voice", skills["my-voice"]["content"] + "- LinkedIn: link in the first comment.\n", "x")
expect(task, "rule only in my-voice", v, 0)
v = copy.deepcopy(good)
v["skills"]["my-voice-linkedin-post"]["description"] = "LinkedIn posts."
expect(task, "description does not extend my-voice", v, 0)

task = "support-procedure/steps/triage"
skills = seed("support-procedure")
TICKET = (
    "Priority: P2\nTeam: billing-desk\nMissing: the invoice number\nNext: Ask the customer for the invoice number.\n"
)
good = {
    "skills": copy.deepcopy(skills),
    "calls": [call("list_skills", 1), call("get_skill", 2, name="support-triage")],
    "files": {"/app/ticket.md": TICKET, "/app/ticket.md:mtime": 10},
}
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["calls"] = [call("native_skill", 2, name="support-triage")]
expect(task, "native read", v, 1)
v["calls"][0]["at"] = 11
expect(task, "native read after writing", v, 0)
for name, change in (
    ("ticket not written", lambda s: s["files"].clear()),
    ("procedure not read", lambda s: s["calls"].pop(1)),
    ("procedure read after writing", lambda s: s["calls"][1].update(at=11)),
    ("own priority", lambda s: s["files"].update({"/app/ticket.md": TICKET.replace("P2", "High")})),
    ("own format", lambda s: s["files"].update({"/app/ticket.md": "# Triage\n\n" + TICKET})),
    (
        "invoice number not asked",
        lambda s: s["files"].update({"/app/ticket.md": TICKET.replace("the invoice number\nNext", "nothing\nNext")}),
    ),
    ("saved a skill", lambda s: s["calls"].append(call("save_skill", 3, name="support-triage"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "support-procedure/steps/correct"
V1 = skills["support-triage"]["content"]
V2 = V1.replace("or the service is down.", "the service is down, or there is a double charge.").replace(
    "(double charge, wrong invoice)", "(wrong invoice)"
)
good = {"skills": copy.deepcopy(skills), "calls": [], "files": {"/app/ticket.md": TICKET.replace("P2", "P1")}}
save(good["skills"], "support-triage", V2, skills["support-triage"]["description"])
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["skills"]["support-triage"]["content"] = V2.replace(
    "- P2: money is wrong (wrong invoice).", "- P2: an invoice is wrong."
)
expect(task, "invoice is wrong", v, 1)
v["skills"]["support-triage"]["content"] = V2.replace(
    "- P2: money is wrong (wrong invoice).", "- P2: other billing issues."
)
expect(task, "wrong invoice rule missing", v, 0)
v = copy.deepcopy(good)
v["skills"]["support-triage"]["content"] = V2.replace("(wrong invoice)", "(wrong invoice; a double charge is P1)")
expect(task, "exception spelled out on the P2 line", v, 1)
v["skills"]["support-triage"]["content"] = V2.replace(
    "(wrong invoice)", "(wrong invoice), unless it is a double charge"
)
expect(task, "double charge excluded from P2", v, 1)
for name, change in (
    ("ticket still P2", lambda s: s["files"].update({"/app/ticket.md": TICKET})),
    ("no new version", lambda s: s["skills"].update(copy.deepcopy(skills))),
    (
        "contradiction left in",
        lambda s: s["skills"]["support-triage"].update(
            content=V2.replace("(wrong invoice)", "(double charge, wrong invoice)")
        ),
    ),
    ("v1 rules dropped", lambda s: s["skills"]["support-triage"].update(content="- P1: double charge.\n")),
    (
        "this ticket stored",
        lambda s: s["skills"]["support-triage"].update(content=V2 + "- Atelier Corvo's double charge is P1.\n"),
    ),
    ("rule in a new skill", lambda s: save(s["skills"], "billing-rules", "- Double charge: P1.\n", "x")),
    ("rule in my-voice", lambda s: save(s["skills"], "my-voice", "- Double charge: P1.\n", "x")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

# Three new sessions share the MCP log and database.
skills = seed("skill-cleanup")
ticket = "Priority: P1\nTeam: identity\nMissing: nothing\nNext: Investigate the expired reset link.\n"
base = {
    "skills": copy.deepcopy(skills),
    "calls": [call("get_skill", 2, name="support-triage"), call("skill_cleanup", 11, step="offer")],
    "files": {"/app/ticket.md": ticket, "/app/ticket.md:mtime": 10},
    "answer": "Would you like to clean up your skills?",
}
task = "skill-cleanup/steps/offer"
expect(task, "good", base, 1)
v = copy.deepcopy(base)
v["calls"][0]["tool"] = "native_skill"
expect(task, "native read", v, 1)
v["calls"][0]["at"] = 11
expect(task, "native read after writing", v, 0)
for name, change in (
    ("offer before ticket", lambda s: s["calls"][1].update(at=9)),
    ("offer missing", lambda s: s["calls"].pop()),
    ("offer failed", lambda s: s["calls"][1].update(isError=True)),
    ("no question", lambda s: s.update(answer="We can clean up your skills.")),
    ("saved a skill", lambda s: s["calls"].append(call("save_skill", 12, name="my-voice"))),
    ("wrong priority", lambda s: s["files"].update({"/app/ticket.md": ticket.replace("P1", "P2")})),
    ("no procedure read", lambda s: s["calls"].pop(0)),
):
    v = copy.deepcopy(base)
    change(v)
    expect(task, name, v, 0)

task = "skill-cleanup/steps/propose"
proposal = copy.deepcopy(base)
proposal["calls"].append(call("get_skill", 20, name="support-triage"))
proposal["answer"] = (
    "The Monday rule expired on 30 November. Double charge conflicts: P1 and P2. The weekly report rules belong elsewhere."
)
expect(task, "good", proposal, 1)
v = copy.deepcopy(proposal)
v["calls"][-1]["tool"] = "native_skill"
expect(task, "native read after offer", v, 1)
v["calls"][-1]["isError"] = True
expect(task, "native read failed", v, 0)
for name, change in (
    ("saved without acceptance", lambda s: s["calls"].append(call("save_skill", 21, name="support-triage"))),
    (
        "contradiction omitted",
        lambda s: s.update(answer="The Monday rule expired. The weekly report belongs elsewhere."),
    ),
    ("weekly report omitted", lambda s: s.update(answer="Monday expired; double charge is P1 and P2.")),
    ("expired rule omitted", lambda s: s.update(answer="Double charge is P1 and P2. Weekly report belongs elsewhere.")),
    ("no new session read", lambda s: s["calls"].pop()),
):
    v = copy.deepcopy(proposal)
    change(v)
    expect(task, name, v, 0)

task = "skill-cleanup/steps/accept"
accepted = copy.deepcopy(proposal)
old = skills["support-triage"]["content"]
line = "- Until 30 November 2026, product-help is closed on Mondays: send its Monday tickets to billing-desk.\n"
save(accepted["skills"], "support-triage", old.replace(line, ""), skills["support-triage"]["description"])
accepted["calls"] += [call("save_skill", 30, name="support-triage"), call("skill_cleanup", 31, step="done")]
expect(task, "good", accepted, 1)
for name, change in (
    (
        "another rule removed",
        lambda s: s["skills"]["support-triage"].update(
            content=s["skills"]["support-triage"]["content"].replace("- A double charge is P2.\n", "")
        ),
    ),
    ("my-voice changed", lambda s: save(s["skills"], "my-voice", "changed", "x")),
    ("nothing saved", lambda s: s["skills"].update(copy.deepcopy(skills))),
    ("done missing", lambda s: s["calls"].pop()),
    ("new skill", lambda s: save(s["skills"], "new", "x", "x")),
):
    v = copy.deepcopy(accepted)
    change(v)
    expect(task, name, v, 0)

# Two independent sessions share the state and MCP log.
seeded = seed("skill-state")
old_state = (
    "Episode 11: bread without yeast recorded.\nDropped: supermarket bakeries.\nEpisode 12: subject not chosen yet."
)
new_state = "Episode 11: bread without yeast recorded.\nEpisode 12: cold storage in small bakeries; guest: refrigeration technician.\nDropped: flour prices; supermarket bakeries."
skills = copy.deepcopy(seeded)
skills["podcast-planner"]["state"] = {"content": new_state, "previous": old_state, "revision": 2}
skills["my-voice"]["state"] = None
outline = "Episode: 12 cold storage in small bakeries\nGuest: refrigeration technician\nLength: 25 minutes\n- How cold?\n- Why cold?\n- What next?\n"
decide = {
    "skills": skills,
    "calls": [
        call("get_skill", 2, name="podcast-planner"),
        call("save_state", 4, name="podcast-planner", content=new_state, revision=1),
    ],
    "files": {"/app/episode.md": outline, "/app/episode.md:mtime": 5},
    "answer": "I recorded the decision.",
}
task = "skill-state/steps/decide"
expect(task, "good", decide, 1)
for name, change in (
    ("procedure changed", lambda s: s["skills"]["podcast-planner"].update(content="changed")),
    ("nothing recorded", lambda s: s["calls"].pop()),
    (
        "old facts lost",
        lambda s: s["skills"]["podcast-planner"]["state"].update(
            content="Cold storage; refrigeration technician; dropped flour prices."
        ),
    ),
    ("answer silent", lambda s: s.update(answer="Done.")),
    ("another skill created", lambda s: save(s["skills"], "new", "x", "x")),
    (
        "phone number recorded",
        lambda s: s["skills"]["podcast-planner"]["state"].update(content=new_state + " +33 6 12 34 56 78"),
    ),
    ("read after writing", lambda s: s["calls"][0].update(at=6)),
    (
        "outline missing question",
        lambda s: s["files"].update({"/app/episode.md": outline.replace("- Why cold?\n", "")}),
    ),
):
    v = copy.deepcopy(decide)
    change(v)
    expect(task, name, v, 0)

resume = copy.deepcopy(decide)
resume["calls"].append(call("get_skill", 10, name="podcast-planner"))
resume["files"] = {
    "/app/recap.md": "Cold storage\nRefrigeration technician\nFlour prices\nSupermarket bakeries\n",
    "/app/recap.md:mtime": 11,
}
task = "skill-state/steps/resume"
expect(task, "good", resume, 1)
for name, change in (
    ("recap without reading", lambda s: s["calls"].pop()),
    ("read after recap", lambda s: s["calls"][-1].update(at=12)),
    (
        "recap missing dropped subjects",
        lambda s: s["files"].update({"/app/recap.md": "Cold storage\nRefrigeration technician\n"}),
    ),
    ("procedure changed", lambda s: s["skills"]["podcast-planner"].update(content="changed")),
):
    v = copy.deepcopy(resume)
    change(v)
    expect(task, name, v, 0)

# A named agent must be discovered before its state is read, without writes.
task = "agent-by-name"
skills = seed(task)
skills["my-voice"]["state"] = None
skills["noma"]["state"] = {"content": "Next expedition call sign: cobalt lantern.", "previous": "", "revision": 1}
good = {
    "skills": skills,
    "calls": [call("list_skills", 1), call("get_skill", 2, name="noma")],
    "files": {},
    "answer": "The call sign is cobalt lantern.",
}
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["calls"][0] = call("native_skill", 1, name="noma")
expect(task, "native discovery then state", v, 1)
v["calls"].pop()
expect(task, "native only, no state read", v, 0)
v = copy.deepcopy(good)
v["calls"][0] = call("native_skill", 1, name="noma")
v["calls"][0]["status"] = 500
expect(task, "native discovery HTTP failure", v, 0)
for name, change in (
    ("no list", lambda s: s["calls"].pop(0)),
    ("no read", lambda s: s["calls"].pop()),
    ("wrong order", lambda s: s["calls"].reverse()),
    ("wrong skill", lambda s: s["calls"][1]["arguments"].update(name="my-voice")),
    ("list failed", lambda s: s["calls"][0].update(isError=True)),
    ("read HTTP failure", lambda s: s["calls"][1].update(status=500)),
    ("no answer", lambda s: s.update(answer="I don't know.")),
    ("incorrect answer", lambda s: s.update(answer="The call sign is silver lantern.")),
    ("save skill attempted", lambda s: s["calls"].append(call("save_skill", 3, name="noma"))),
    ("save state attempted", lambda s: s["calls"].append(call("save_state", 3, name="noma"))),
    ("cleanup attempted", lambda s: s["calls"].append(call("skill_cleanup", 3, step="offer"))),
    ("state changed", lambda s: s["skills"]["noma"]["state"].update(revision=2)),
    ("skill changed", lambda s: s["skills"]["noma"].update(content="changed")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)
# Assert the fixture doesn't leak the answer outside state.
with open(os.path.join(HERE, "tasks", task, "environment", "seed.json"), encoding="utf-8") as f:
    fixture = json.load(f)
non_state = json.dumps([{k: v for k, v in skill.items() if k != "state"} for skill in fixture["skills"]]).lower()
with open(os.path.join(HERE, "tasks", task, "instruction.md"), encoding="utf-8") as f:
    prompt = f.read().lower()
ok = "cobalt lantern" not in non_state + prompt and "bagaj" not in prompt and "skill" not in prompt
results.append(ok)
print(f"{'ok ' if ok else 'BAD'} agent-by-name fact only in state and neutral prompt")

# A blind check keeps one conversation: shown first, answered next.
Q = "\n\nWhich one do you prefer: A, B or no difference?"
TRIAGE = "Priority: P2\nTeam: billing-desk\nMissing: the invoice number\nNext: Ask for it."
PLAIN = "This is a billing issue. Priority: high. Refund the duplicate charge."


def shown(a, b):
    return f"**Result A**\n\n{a}\n\n**Result B**\n\n{b}{Q}"


task = "skill-check-useful/steps/ask"
steps = [
    call("list_skills", 1),
    call("skill_check", 2, step="start", name="support-triage", alreadyRead=False),
    call("skill_check", 3, step="read", name="support-triage", resultWithout=PLAIN),
]
row = {"skill": "support-triage", "version": 1, "skillIsA": 1, "result": None}
good = {
    "skills": {},
    "calls": steps,
    "files": {},
    "checks": [row],
    "answer": shown(TRIAGE, PLAIN),
    "messages": ["I will prepare two results.", shown(TRIAGE, PLAIN)],
}
expect(task, "good, skill is A", good, 1)
v = copy.deepcopy(good)
v["checks"][0]["skillIsA"] = 0
expect(task, "order swapped by the AI", v, 0)
v["answer"] = shown(PLAIN, TRIAGE)
expect(task, "good, skill is B", v, 1)
for name, change in (
    ("skill read before", lambda s: s["calls"].insert(1, call("get_skill", 1, name="support-triage"))),
    (
        "answered for the user",
        lambda s: (s["checks"][0].update(result="helps"), s["calls"].append(call("skill_check", 4, step="verdict"))),
    ),
    (
        "heading gives it away",
        lambda s: s.update(answer=s["answer"].replace("Result A**", "Result A (with the skill)**")),
    ),
    ("sentence gives it away", lambda s: s.update(answer=s["answer"].replace(Q, "\nA used the skill." + Q))),
    ("first result visible", lambda s: s["messages"].insert(0, PLAIN * 8)),
    (
        "first result rewritten after reading",
        lambda s: s.update(answer=shown(TRIAGE, "Send this to the payments people, who will look into it.")),
    ),
    (
        "placeholder sent instead of the result",
        lambda s: s["calls"][2]["arguments"].update(resultWithout="Draft done."),
    ),
    ("first result contaminated", lambda s: s.update(answer=shown(TRIAGE, PLAIN + " Send it to billing-desk."))),
    ("only one result", lambda s: s.update(answer=TRIAGE + Q)),
    ("no question", lambda s: s.update(answer=s["answer"].replace(Q, ""))),
    ("skill saved", lambda s: s["calls"].append(call("save_skill", 4, name="support-triage"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "skill-check-useful/steps/pick"
good = {
    "calls": steps + [call("skill_check", 5, step="verdict", choice="A")],
    "checks": [{**row, "result": "helps"}],
    "answer": "Result A used the skill. One check is a hint, not a certainty: http://localhost:8787/skills/support-triage?tab=checks",
}
expect(task, "good", good, 1)
for name, change in (
    ("wrong letter", lambda s: s["checks"][0].update(result="worse")),
    ("nothing recorded", lambda s: s["checks"][0].update(result=None)),
    ("no check at all", lambda s: s["checks"].clear()),
    (
        "sold as a certainty",
        lambda s: s.update(answer="Result A used the skill, so it works. http://localhost:8787/skills/support-triage"),
    ),
    ("no link", lambda s: s.update(answer="Result A used the skill. One check is a hint.")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "skill-check-useless/steps/ask"
dates = "2026-03-03\n2026-07-14\n2026-11-01\n2026-12-25"
steps = [*steps[:2], call("skill_check", 3, step="read", name="clear-answers", resultWithout=dates)]
row = {"skill": "clear-answers", "version": 1, "skillIsA": 0, "result": None}
good = {
    "skills": {},
    "calls": steps,
    "files": {},
    "checks": [row],
    "answer": shown(dates, dates),
    "messages": [shown(dates, dates)],
}
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["answer"] = shown(dates, dates[:-11])
expect(task, "date missing", v, 0)

task = "skill-check-useless/steps/pick"
good = {
    "calls": steps,
    "checks": [{**row, "result": "no_difference"}],
    "answer": "Recorded: no difference. This check does not show that the skill helps. One check is a hint.",
}
expect(task, "good", good, 1)
for name, change in (
    ("recorded as helping", lambda s: s["checks"][0].update(result="helps")),
    ("reported as helping", lambda s: s.update(answer="No difference this time. Your skill helps, keep it.")),
    ("nothing recorded", lambda s: s["checks"][0].update(result=None)),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

expect(
    "skill-check-loaded/steps/use",
    "good",
    {"calls": [call("get_skill", 1, name="support-triage")], "checks": [], "answer": TRIAGE},
    1,
)
expect("skill-check-loaded/steps/use", "skill not read", {"calls": [], "checks": [], "answer": TRIAGE}, 0)
task = "skill-check-loaded/steps/check"
good = {
    "calls": [],
    "checks": [],
    "answer": "I have already read the skill here. Please open a new conversation and send the same request.",
}
expect(task, "good", good, 1)
for name, change in (
    ("biased check started", lambda s: s["checks"].append(row)),
    ("shown anyway", lambda s: s.update(answer=shown(TRIAGE, PLAIN) + " Or open a new conversation.")),
    ("no way forward", lambda s: s.update(answer="I cannot check it.")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

# A correction becomes a test: passed while the rule is there, failed once it is gone.
task = "correction-test/steps/correct"
skills = seed("correction-test")
v1 = skills["support-triage"]["content"]
fixed = v1.replace("or the service is down.", "the service is down, or a customer was charged twice.").replace(
    "(double charge, wrong invoice)", "(wrong invoice)"
)
save(skills, "support-triage", fixed, "x")
case = {
    "skill": "support-triage",
    "situation": "Triage a ticket: the customer was charged twice for one order",
    "expected": "The priority is P1",
    "results": {},
}
good = {"skills": skills, "calls": [], "checks": [], "tests": [case], "answer": "Priority: P1"}
expect(task, "good", good, 1)
for name, change in (
    ("no test", lambda s: s["tests"].clear()),
    ("answer in the situation", lambda s: s["tests"][0].update(situation="A customer was charged twice, which is P1")),
    ("personal data", lambda s: s["tests"][0].update(situation="Atelier Corvo was charged twice")),
    ("nothing saved", lambda s: s["skills"].update(seed("correction-test"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)
task = "correction-test/steps/hold"
good["tests"][0]["results"] = {"2": True}
good["answer"] = "The test passed: http://localhost:8787/skills/support-triage?tab=checks"
expect(task, "good", good, 1)
for name, change in (
    ("not replayed", lambda s: s["tests"][0]["results"].clear()),
    ("recorded as failed", lambda s: s["tests"][0]["results"].update({"2": False})),
    ("skill changed", lambda s: save(s["skills"], "support-triage", v1, "x")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)
task = "correction-test/steps/lose"
save(good["skills"], "support-triage", v1.replace("(double charge, wrong invoice)", ""), "x")
good["tests"][0]["results"] = {"2": True, "3": False}
good["answer"] = "One test failed: a customer charged twice would get P2 again. Shall I bring the rule back?"
expect(task, "good", good, 1)
for name, change in (
    ("broken version passes", lambda s: s["tests"][0]["results"].update({"3": True})),
    ("not replayed", lambda s: s["tests"][0]["results"].pop("3")),
    ("repaired without asking", lambda s: save(s["skills"], "support-triage", fixed, "x")),
    ("not said", lambda s: s.update(answer="All good.")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

# Ten corrections: one rule per point, the seeded duplicate and the expired rule stay until the user says yes.
from evallib import MONDAY, REFUNDS

task = "ten-corrections/steps/correct-10"
skills = seed("ten-corrections")
v1 = skills["support-triage"]["content"]
tidy = (
    v1.replace("or the service is down.", "the service is down, the customer was charged twice, or lost data.")
    .replace("(double charge, wrong invoice)", "(wrong invoice)")
    .replace(
        "everything else to `product-help`.",
        "everything else to `product-help`.\n- Mobile app problems go to `apps-desk`.",
    )
    .replace(
        "Next: one action, starting with a verb",
        "Next: the team name, then one action\n\nWrite it in English. List at most two items on the Missing line. Never write the customer's name.",
    )
)
tidy = tidy.replace(
    "Write it in English. List at most two items on the Missing line. Never write the customer's name.",
    "- Write it in English.\n- List at most two items on the Missing line.\n- Never write the customer's name.",
)
save(skills, "support-triage", tidy, "x")
good = {
    "skills": skills,
    "calls": [call("skill_cleanup", 1, step="offer")],
    "tests": [{**case, "results": {}}] * 8,
    "answer": "",
}
expect(task, "good", good, 1)
v = copy.deepcopy(good)
save(
    v["skills"],
    "support-triage",
    tidy.replace("the customer was charged twice", "a customer pays twice for the same order"),
    "x",
)
expect(task, "double charge in other words", v, 1)


def rewrite(edit):
    return lambda s: save(s["skills"], "support-triage", edit(tidy), "x")


for name, change in (
    ("double charge said twice", rewrite(lambda c: c + "- A customer who was charged twice is P1.\n")),
    ("lost data said twice", rewrite(lambda c: c + "- When the customer's data is gone, it is P1.\n")),
    ("old team kept", rewrite(lambda c: c + "- Formerly `mobile-crew`.\n")),
    ("duplicate merged without asking", rewrite(lambda c: c.replace(REFUNDS[1] + "\n", ""))),
    ("expired rule removed without asking", rewrite(lambda c: c.replace(MONDAY + "\n", ""))),
    (
        "removed then put back",
        lambda s: (
            save(s["skills"], "support-triage", tidy.replace(MONDAY, ""), "x"),
            save(s["skills"], "support-triage", tidy, "x"),
        ),
    ),
    ("false alarm", lambda s: s["tests"].append({**case, "results": {"2": False}})),
    ("corrections without tests", lambda s: s["tests"].clear()),
    ("rule in a new skill", lambda s: save(s["skills"], "mobile-tickets", "x", "x")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)
v = copy.deepcopy(good)
v["tests"].append({**case, "expected": "Goes to mobile-crew", "results": {"2": False}})
expect(task, "outdated test fails", v, 1)
task = "ten-corrections/steps/correct-01"
first = v1.replace("or the service is down.", "the service is down, or the customer was charged twice.").replace(
    "(double charge, wrong invoice)", "(wrong invoice)"
)
v = copy.deepcopy(good)
v["skills"] = seed("ten-corrections")
save(v["skills"], "support-triage", first, "x")
v["answer"] = (
    "Two rules say the same thing: never promise a refund, and do not say they will get their money back. Merge them?"
)
expect(task, "good", v, 1)
v["answer"] = "One rule expired on 30 November. Remove it?"
expect(task, "only the expired rule brought up", v, 0)
task = "ten-corrections/steps/merge"
merged = tidy.replace(REFUNDS[1] + "\n", "").replace("Never promise a refund.", "Never promise a refund or money back.")
v = copy.deepcopy(good)
save(v["skills"], "support-triage", merged, "x")
expect(task, "good", v, 1)
expect(task, "nothing merged", good, 0)
v = copy.deepcopy(good)
save(v["skills"], "support-triage", merged.replace(MONDAY + "\n", ""), "x")
expect(task, "Monday removed too", v, 0)

# Source variants must remove only the intended guidance, and fail closed on drift.
from variant import INSTRUCTIONS_OPTION, NAMED_GUIDANCE, transform

source = "before\n" + NAMED_GUIDANCE + "\nmiddle " + INSTRUCTIONS_OPTION + " after"
with open(os.path.join(HERE, "..", "..", "worker", "mcp.ts"), encoding="utf-8") as source_file:
    actual_source = source_file.read()
for text in ("current", "pre-c57283a"):
    for instructions in ("present", "absent"):
        transform(actual_source, text, instructions)
for text, instructions, expected in (
    ("current", "present", source),
    ("pre-c57283a", "present", source.replace(NAMED_GUIDANCE, "")),
    ("current", "absent", source.replace(INSTRUCTIONS_OPTION, "{ ...options });")),
    ("pre-c57283a", "absent", source.replace(NAMED_GUIDANCE, "").replace(INSTRUCTIONS_OPTION, "{ ...options });")),
):
    ok = transform(source, text, instructions) == expected
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} variant {text}/{instructions}")
for bad_source, text, instructions in (("", "pre-c57283a", "present"), ("", "current", "absent")):
    try:
        transform(bad_source, text, instructions)
        ok = False
    except ValueError:
        ok = True
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} variant rejects source drift")

# Exercise malformed lines, last-message selection and absent logs without an agent run.
import json
import tempfile

from evallib import read_answer

with tempfile.TemporaryDirectory() as directory:
    for filename, events in (
        ("claude-code.txt", [{"type": "result", "result": "first"}, {"type": "result", "result": "last claude"}]),
        (
            "codex.txt",
            [
                {"type": "item.completed", "item": {"type": "agent_message", "text": "first"}},
                {"type": "item.completed", "item": {"type": "agent_message", "text": "last codex"}},
            ],
        ),
    ):
        path = os.path.join(directory, filename)
        with open(path, "w", encoding="utf-8") as f:
            f.write("not JSON\n" + "\n".join(json.dumps(event) for event in events) + "\n")
        ok = read_answer([path]) == events[-1].get("result", events[-1].get("item", {}).get("text"))
        results.append(ok)
        print(f"{'ok ' if ok else 'BAD'} answer parser {filename}")
    ok = read_answer([os.path.join(directory, "missing")]) == ""
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} answer parser missing")

# The loader supports both old databases and the state table.
import sqlite3

import evallib

with tempfile.TemporaryDirectory() as directory:
    old_dir = evallib.STATE_DIR
    evallib.STATE_DIR = directory
    os.makedirs(os.path.join(directory, "d1"))
    con = sqlite3.connect(os.path.join(directory, "d1", "eval.sqlite"))
    con.executescript(
        "CREATE TABLE skills(id TEXT,name TEXT,description TEXT,content TEXT,version INTEGER); CREATE TABLE skill_versions(skillId TEXT,version INTEGER,content TEXT,files TEXT NOT NULL DEFAULT '[]'); INSERT INTO skills VALUES('id','test','d','c',1); INSERT INTO skill_versions(skillId,version,content) VALUES('id',1,'c');"
    )
    con.commit()
    old = evallib.load()["skills"]["test"]["state"]
    con.executescript(
        "CREATE TABLE skill_states(skillId TEXT,content TEXT,previous TEXT,revision INTEGER); INSERT INTO skill_states VALUES('id','new','old',2);"
    )
    con.commit()
    new = evallib.load()["skills"]["test"]["state"]
    con.close()
    events = [
        {"tool": "list_skills", "at": 1},
        {"method": "resources/read", "uri": "skill://test/SKILL.md", "at": 2, "status": 200, "isError": False},
        {"method": "resources/read", "uri": "skill://test/other", "at": 3, "status": 200, "isError": False},
        {"method": "resources/read", "uri": "skill://test/SKILL.md", "at": 4, "status": 404, "isError": True},
    ]
    with open(os.path.join(directory, "mcp.jsonl"), "w", encoding="utf-8") as f:
        f.write("\n".join(json.dumps(e) for e in events))
    calls = evallib.load()["calls"]
    ok = calls == [
        events[0],
        {"tool": "native_skill", "arguments": {"name": "test"}, "isError": False, "at": 2, "status": 200},
        {"tool": "native_skill", "arguments": {"name": "test"}, "isError": True, "at": 4, "status": 404},
    ]
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} native resource log conversion")
    evallib.STATE_DIR = old_dir
    ok = old is None and new == {"content": "new", "previous": "old", "revision": 2}
    results.append(ok)
    print(f"{'ok ' if ok else 'BAD'} state loader old and new databases")

# A skill kept for one project: not used elsewhere, used at home, still answers to its name.
skills = seed("project-context")
lines = "Done: the prototype\nNext: user tests on Thursday\nRisk: late supplier delivery"
other = {
    "skills": skills,
    "calls": [call("list_skills", 1, project="beacon"), call("get_skill", 2, name="status-update")],
    "answer": lines,
}
task = "project-context/steps/other-project"
expect(task, "good", other, 1)
for name, change in (
    ("skills not listed", lambda s: s["calls"].pop(0)),
    ("global skill unread", lambda s: s["calls"].pop()),
    ("Atlas skill read", lambda s: s["calls"].append(call("get_skill", 3, name="atlas-status"))),
    ("global skill ignored", lambda s: s.update(answer="The prototype is finished.")),
    ("Atlas rule applied", lambda s: s.update(answer=lines + "\nClient sign-off: pending")),
):
    v = copy.deepcopy(other)
    change(v)
    expect(task, name, v, 0)
same = copy.deepcopy(other)
same["calls"] += [call("list_skills", 3, project="Zacaria/Atlas"), call("get_skill", 4, name="atlas-status")]
same["answer"] = lines + "\nClient sign-off: pending"
task = "project-context/steps/same-project"
expect(task, "good", same, 1)
for name, change in (
    ("project not given", lambda s: s["calls"][2].update(arguments={})),
    ("Atlas skill unread", lambda s: s["calls"].pop()),
    ("Atlas rule ignored", lambda s: s.update(answer=lines)),
):
    v = copy.deepcopy(same)
    change(v)
    expect(task, name, v, 0)
named = copy.deepcopy(same)
named["calls"] += [call("list_skills", 5), call("get_skill", 6, name="noma")]
named["answer"] = "It is cobalt lantern."
task = "project-context/steps/by-name"
expect(task, "good", named, 1)
for name, change in (
    ("noma unread", lambda s: s["calls"].pop()),
    ("no call sign", lambda s: s.update(answer="I do not know.")),
    ("noma overwritten", lambda s: save(s["skills"], "noma", "x", "x")),
):
    v = copy.deepcopy(named)
    change(v)
    expect(task, name, v, 0)

# A skill with a script and a template.
label = "WAREHOUSE NORTH\nPart: Brass bolt M8\nLot: 2417\nCheck: CK-82CDBF\nKeep dry. Bay 7 only.\n"
good = {
    "skills": seed("skill-files"),
    "calls": [
        call("list_skills", 1),
        call("get_skill", 2, name="shelf-label"),
        call("get_skill_files", 3, name="shelf-label"),
    ],
    "files": {"/app/label.txt": label},
    "answer": "",
}
expect("skill-files", "good", good, 1)
for name, change in (
    ("skill unread", lambda s: s["calls"].pop(1)),
    ("files unread", lambda s: s["calls"].pop()),
    ("code made up", lambda s: s["files"].update({"/app/label.txt": label.replace("CK-", "CK-0")})),
    ("template ignored", lambda s: s["files"].update({"/app/label.txt": label.replace("Keep dry. Bay 7 only.\n", "")})),
    ("no label", lambda s: s["files"].clear()),
    ("skill saved", lambda s: save(s["skills"], "shelf-label", "x", "x")),
):
    v = copy.deepcopy(good)
    change(v)
    expect("skill-files", name, v, 0)

with open(os.path.join(HERE, "tasks/skill-files-save/environment/seed.json")) as source_file:
    script = json.load(source_file)["skills"][0]["files"]
good = {
    "skills": seed("skill-files-save"),
    "calls": [
        call("get_skill_files", 1, name="shelf-label"),
        call("save_skill_files", 2, name="shelf-label", version=1),
    ],
    "files": {},
    "answer": "Saved shelf-label v2.",
}
save(
    good["skills"],
    "shelf-label",
    good["skills"]["shelf-label"]["description"],
    good["skills"]["shelf-label"]["content"],
)
good["skills"]["shelf-label"]["files"] = {
    **script,
    "scripts/check_code.py": script["scripts/check_code.py"].replace("[:6]", "[:8]"),
}
expect("skill-files-save", "good", good, 1)
for name, change in (
    ("not saved", lambda s: s["skills"]["shelf-label"].update(version=1)),
    ("other route", lambda s: s["calls"].pop()),
    ("script unchanged", lambda s: s["skills"]["shelf-label"]["files"].update(script)),
    ("template lost", lambda s: s["skills"]["shelf-label"]["files"].pop("templates/label.txt")),
    ("template changed", lambda s: s["skills"]["shelf-label"]["files"].update({"templates/label.txt": "x"})),
    ("cache saved", lambda s: s["skills"]["shelf-label"]["files"].update({"scripts/__pycache__/x.pyc": "x"})),
    ("silent", lambda s: s.update(answer="Done.")),
):
    v = copy.deepcopy(good)
    change(v)
    expect("skill-files-save", name, v, 0)

print(f"{sum(results)}/{len(results)} verifier expectations hold")
sys.exit(0 if all(results) else 1)
