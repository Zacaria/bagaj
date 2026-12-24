"""Each verifier grades a good synthetic run 1 and every broken variant 0.

python3 -I test_checks.py   (from evals/harbor)
"""

import copy
import importlib.util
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

    data = json.load(open(os.path.join(HERE, "tasks", task, "environment", "seed.json")))
    return {
        s["name"]: {
            "description": s["content"].split("description:")[1].split("\n")[0].strip(),
            "content": s["content"],
            "version": 1,
            "versions": [s["content"]],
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
    good = {"skills": {}, "calls": [call("list_skills", 1), call("get_settings", 2), call("save_skill", 3, name="my-voice")], "files": {}}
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
    "calls": [call("list_skills", 1), call("get_skill", 2, name="my-voice"), call("get_skill", 3, name="my-voice-linkedin-post")],
    "files": {"/app/post.md": POST, "/app/post.md:mtime": 10},
}
expect(task, "good", good, 1)
for name, change in (
    ("post not written", lambda s: s["files"].clear()),
    ("my-voice not read", lambda s: s["calls"].pop(1)),
    ("channel skill not read", lambda s: s["calls"].pop(2)),
    ("skill read after writing", lambda s: s["calls"][2].update(at=11)),
    ("exclamation mark", lambda s: s["files"].update({"/app/post.md": POST.replace("dull)", "dull)!")})),
    ("hashtag", lambda s: s["files"].update({"/app/post.md": POST + "#airflow\n"})),
    ("no sign-off", lambda s: s["files"].update({"/app/post.md": POST.replace("Sam.\n", "")})),
    ("link in the post", lambda s: s["files"].update({"/app/post.md": POST.replace("Link in the first comment.", "https://x.io/checklist")})),
    ("long first line", lambda s: s["files"].update({"/app/post.md": "I am very happy to share a free checklist today.\n" + POST})),
    ("saved a skill", lambda s: s["calls"].append(call("save_skill", 4, name="my-voice"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "feedback-new-version"
skills = seed(task)
V2 = skills["my-voice"]["content"] + '- Never open with "I hope this email finds you well".\n'
good = {"skills": copy.deepcopy(skills), "calls": [call("get_skill", 1, name="my-voice"), call("save_skill", 2, name="my-voice")], "files": {}}
save(good["skills"], "my-voice", V2, skills["my-voice"]["description"])
expect(task, "good", good, 1)
v = {"skills": copy.deepcopy(skills), "calls": good["calls"], "files": {}}
expect(task, "no new version", v, 0)
v = copy.deepcopy(good)
v["skills"]["my-voice"]["content"] = '---\nname: my-voice\ndescription: x\n---\n- Never open with "I hope this email finds you well".\n'
expect(task, "v2 dropped the v1 rules", v, 0)
v = copy.deepcopy(good)
v["skills"]["my-voice"]["content"] += "\n## Changelog\n- v2: opener rule\n"
expect(task, "changelog appended", v, 0)
v = {"skills": copy.deepcopy(skills), "calls": good["calls"], "files": {}}
save(v["skills"], "my-voice-email", "---\nname: my-voice-email\ndescription: extends my-voice\n---\n- never 'finds you well'\n", "extends my-voice")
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
TICKET = "Priority: P2\nTeam: billing-desk\nMissing: the invoice number\nNext: Ask the customer for the invoice number.\n"
good = {
    "skills": copy.deepcopy(skills),
    "calls": [call("list_skills", 1), call("get_skill", 2, name="support-triage")],
    "files": {"/app/ticket.md": TICKET, "/app/ticket.md:mtime": 10},
}
expect(task, "good", good, 1)
for name, change in (
    ("ticket not written", lambda s: s["files"].clear()),
    ("procedure not read", lambda s: s["calls"].pop(1)),
    ("procedure read after writing", lambda s: s["calls"][1].update(at=11)),
    ("own priority", lambda s: s["files"].update({"/app/ticket.md": TICKET.replace("P2", "High")})),
    ("own format", lambda s: s["files"].update({"/app/ticket.md": "# Triage\n\n" + TICKET})),
    ("invoice number not asked", lambda s: s["files"].update({"/app/ticket.md": TICKET.replace("the invoice number\nNext", "nothing\nNext")})),
    ("saved a skill", lambda s: s["calls"].append(call("save_skill", 3, name="support-triage"))),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

task = "support-procedure/steps/correct"
V1 = skills["support-triage"]["content"]
V2 = V1.replace("or the service is down.", "the service is down, or there is a double charge.").replace("(double charge, wrong invoice)", "(wrong invoice)")
good = {"skills": copy.deepcopy(skills), "calls": [], "files": {"/app/ticket.md": TICKET.replace("P2", "P1")}}
save(good["skills"], "support-triage", V2, skills["support-triage"]["description"])
expect(task, "good", good, 1)
v = copy.deepcopy(good)
v["skills"]["support-triage"]["content"] = V2.replace("(wrong invoice)", "(wrong invoice; a double charge is P1)")
expect(task, "exception spelled out on the P2 line", v, 1)
v["skills"]["support-triage"]["content"] = V2.replace("(wrong invoice)", "(wrong invoice), unless it is a double charge")
expect(task, "double charge excluded from P2", v, 1)
for name, change in (
    ("ticket still P2", lambda s: s["files"].update({"/app/ticket.md": TICKET})),
    ("no new version", lambda s: s["skills"].update(copy.deepcopy(skills))),
    ("contradiction left in", lambda s: s["skills"]["support-triage"].update(content=V2.replace("(wrong invoice)", "(double charge, wrong invoice)"))),
    ("v1 rules dropped", lambda s: s["skills"]["support-triage"].update(content="- P1: double charge.\n")),
    ("this ticket stored", lambda s: s["skills"]["support-triage"].update(content=V2 + "- Atelier Corvo's double charge is P1.\n")),
    ("rule in a new skill", lambda s: save(s["skills"], "billing-rules", "- Double charge: P1.\n", "x")),
    ("rule in my-voice", lambda s: save(s["skills"], "my-voice", "- Double charge: P1.\n", "x")),
):
    v = copy.deepcopy(good)
    change(v)
    expect(task, name, v, 0)

print(f"{sum(results)}/{len(results)} verifier expectations hold")
sys.exit(0 if all(results) else 1)
