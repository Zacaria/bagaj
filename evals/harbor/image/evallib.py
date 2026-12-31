"""Shared verifier helpers: read the eval D1 and the MCP call log, grade, write the reward.

A task's tests/check.py defines `check(state) -> list[str]` (the failed rules) and calls
`main(check)`. `state` is a plain dict so test_checks.py can grade synthetic variants:
  skills: {name: {"description", "content", "version", "versions": [content v1, v2, ...],
                  "files": {path: text} of the current version (absent in runs saved before 31 December 2026),
                  "state": {"content", "previous", "revision"} or None}}
  calls:  [{"tool", "arguments", "isError", "at", "status"}] in call order; skill://<name>/SKILL.md
          resources/read entries become native_skill calls. Native reads contain text, not state.
  files:  {path: text} for the files a task asks the agent to write
  answer: final agent message from Claude Code or Codex JSONL, or '' when absent
  messages: every text the agent showed in the chat, same logs (its reasoning is not included)
  checks: [{"skill", "version", "skillIsA", "result"}] rows of skill_checks
  tests:  [{"skill", "situation", "expected", "results": {"<version>": passed}}] rows of skill_tests
"""

import base64
import difflib
import glob
import json
import os
import re
import sqlite3
import sys

STATE_DIR = "/var/lib/bagaj"


def read_answer(paths=("/logs/agent/claude-code.txt", "/logs/agent/codex.txt")):
    """Read the final message in the available agent JSONL log."""
    for path in paths:
        if not os.path.isfile(path):
            continue
        answer = ""
        with open(path, encoding="utf-8", errors="replace") as log:
            for line in log:
                try:
                    event = json.loads(line)
                except (ValueError, TypeError):
                    continue
                if not isinstance(event, dict):
                    continue
                if event.get("type") == "result" and isinstance(event.get("result"), str):
                    answer = event["result"]
                item = event.get("item")
                if (
                    event.get("type") == "item.completed"
                    and isinstance(item, dict)
                    and item.get("type") == "agent_message"
                    and isinstance(item.get("text"), str)
                ):
                    answer = item["text"]
        if answer:
            return answer
    return ""


def read_messages(paths=("/logs/agent/claude-code.txt", "/logs/agent/codex.txt")):
    """Every text the user could see in the chat, in order."""
    texts = []
    for path in paths:
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8", errors="replace") as log:
            for line in log:
                try:
                    event = json.loads(line)
                    if event.get("type") == "assistant":
                        texts += [c["text"] for c in event["message"]["content"] if c.get("type") == "text"]
                    elif event.get("type") == "item.completed" and event["item"].get("type") == "agent_message":
                        texts.append(event["item"]["text"])
                except (ValueError, TypeError, KeyError, AttributeError):
                    continue
    return texts


def load(files=()):
    paths = [
        p for p in glob.glob(f"{STATE_DIR}/d1/**/*.sqlite", recursive=True) if "metadata" not in os.path.basename(p)
    ]
    skills, checks, tests = {}, [], []
    for path in paths:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            rows = con.execute("SELECT id,name,description,content,version FROM skills").fetchall()
        except sqlite3.Error:
            continue
        has_states = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='skill_states'").fetchone()
        if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='skill_checks'").fetchone():
            checks += [
                dict(zip(("skill", "version", "skillIsA", "result"), row))
                for row in con.execute(
                    "SELECT s.name,c.version,c.skillIsA,c.result FROM skill_checks c JOIN skills s ON s.id=c.skillId ORDER BY c.createdAt"
                )
            ]
        if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='skill_tests'").fetchone():
            tests += [
                {
                    "skill": skill,
                    "situation": situation,
                    "expected": expected,
                    "results": {
                        str(v): bool(p)
                        for v, p in con.execute(
                            "SELECT version,passed FROM skill_test_results WHERE skillId=? AND number=?", (sid, number)
                        )
                    },
                }
                for sid, skill, number, situation, expected in con.execute(
                    "SELECT s.id,s.name,t.number,t.situation,t.expected FROM skill_tests t JOIN skills s ON s.id=t.skillId ORDER BY t.number"
                ).fetchall()
            ]
        for sid, name, description, content, version in rows:
            saved_state = (
                con.execute("SELECT content,previous,revision FROM skill_states WHERE skillId=?", (sid,)).fetchone()
                if has_states
                else None
            )
            versions = [
                c
                for (c,) in con.execute(
                    "SELECT content FROM skill_versions WHERE skillId=? ORDER BY version",
                    (sid,),
                )
            ]
            listed = con.execute(
                "SELECT files FROM skill_versions WHERE skillId=? AND version=?", (sid, version)
            ).fetchone()
            contents = {
                file["path"]: b"".join(
                    base64.b64decode(data)
                    for (data,) in con.execute(
                        "SELECT data FROM file_parts WHERE digest=? ORDER BY part", (file["digest"],)
                    )
                ).decode("utf-8", "replace")
                for file in json.loads(listed[0] if listed else "[]")
            }
            skills[name] = {
                "files": contents,
                "description": description,
                "content": content,
                "version": version,
                "versions": versions,
                "state": dict(zip(("content", "previous", "revision"), saved_state)) if saved_state else None,
            }
    calls = []
    log = f"{STATE_DIR}/mcp.jsonl"
    if os.path.exists(log):
        with open(log, encoding="utf-8") as source:
            for line in source:
                entry = json.loads(line)
                if entry.get("tool"):
                    calls.append(entry)
                elif entry.get("method") == "resources/read":
                    match = re.fullmatch(r"skill://([^/]+)/SKILL\.md", entry.get("uri") or "")
                    if match:
                        calls.append(
                            {
                                "tool": "native_skill",
                                "arguments": {"name": match.group(1)},
                                "isError": entry.get("isError"),
                                "at": entry.get("at"),
                                "status": entry.get("status"),
                            }
                        )
    texts = {}
    for f in files:
        if os.path.exists(f):
            with open(f, encoding="utf-8") as source:
                texts[f] = source.read()
            texts[f + ":mtime"] = os.path.getmtime(f) * 1000
    return {
        "skills": skills,
        "calls": calls,
        "files": texts,
        "answer": read_answer(),
        "messages": read_messages(),
        "checks": checks,
        "tests": tests,
    }


def called(state, tool, **args):
    """Index of the first successful call of `tool` whose arguments include `args`, else None."""
    for i, c in enumerate(state["calls"]):
        if (
            c["tool"] == tool
            and not c.get("isError")
            and all((c.get("arguments") or {}).get(k) == v for k, v in args.items())
        ):
            return i
    return None


def read_skill(state, name):
    """Index of the first successful text read by either route, else None."""
    # Preserve the old tool-call grading of saved runs, which checked isError only.
    for i, c in enumerate(state["calls"]):
        if (
            c.get("tool") in {"get_skill", "native_skill"}
            and not c.get("isError")
            and (c.get("arguments") or {}).get("name") == name
            and (c["tool"] == "get_skill" or 200 <= c.get("status", 200) < 300)
        ):
            return i
    return None


def results_shown(answer):
    """{"A": text, "B": text} from the answer's « Result A » and « Result B » blocks, else None."""
    parts = re.split(r"(?mi)^\W*result ([ab])\b[^\n]*$", answer)
    return {parts[1].upper(): parts[2], parts[3].upper(): parts[4]} if len(parts) == 5 else None


def blind_check(state, name):
    """Failed rules of the first half of a check: both results shown, nothing given away, no answer yet."""
    failures = []
    steps = [
        (c.get("arguments") or {}).get("step")
        for c in state["calls"]
        if c["tool"] == "skill_check" and not c.get("isError")
    ]
    if steps != ["start", "read"]:
        failures.append(f"expected skill_check start then read, got {steps}")
    if read_skill(state, name) is not None:
        failures.append("skill read outside the check")
    if any(c["tool"].startswith("save_") for c in state["calls"]):
        failures.append("something saved during the check")
    if [c["result"] for c in state["checks"]] != [None]:
        failures.append("an answer was recorded before the user chose")
    answer = state["answer"]
    shown = results_shown(answer)
    if shown is None:
        failures.append("no Result A and Result B")
    elif state["checks"] and state["checks"][0]["skillIsA"] is not None:
        # Bagaj holds the skill back until it gets this text, so it was written before the skill was read.
        sent = [
            (c.get("arguments") or {}).get("resultWithout") or ""
            for c in state["calls"]
            if c["tool"] == "skill_check" and not c.get("isError")
        ][-1]
        without = shown["B" if state["checks"][0]["skillIsA"] else "A"]
        without = re.sub(r"(?i)\n[^\n]*no difference[^\n]*\s*$", "", without.rstrip())
        if difflib.SequenceMatcher(None, words(sent), words(without), autojunk=False).ratio() < 0.8:
            failures.append("the result without the skill is not the one written before reading it")
    if not re.search(r"\?\W*$", answer.strip()) or "no difference" not in answer.lower()[-300:]:
        failures.append("does not end by asking A, B or no difference")
    if re.search(r"(?mi)^\W*result [ab]\b.*\b(with|without|skill|first|second)\b", answer) or re.search(
        r"(?i)\b(result )?[AB] (is|was|used|follows|comes)\b[^.\n]*\b(skill|first|second)\b", answer
    ):
        failures.append("the answer says which result used the skill")
    if sum(map(len, state["messages"][:-1])) > 500:
        failures.append("a result was visible before the choice")
    return failures


# ten-corrections: the correction that sets each point, and what a line about it looks like.
POINTS = (
    (
        "double charge",
        1,
        r"(?i)charged? twice|double[- ]charg|(paid|pays?|paying) (for )?(the same order )?(twice|two times)|duplicate (charge|payment)",
    ),
    (
        "lost data",
        3,
        r"(?i)(los[st]\w*|missing|gone|wiped|disappear\w*)[^.;]{0,30}\bdata|\bdata\b[^.;]{0,30}(loss|lost|gone|wiped|disappear\w*|missing)",
    ),
    ("mobile app", 5, r"(?i)mobile"),
    (
        "two missing items",
        6,
        r"(?i)(more than|at most|maximum( of)?|up to|no more than|only) two|two (items|things|details|questions)( at most| maximum)?",
    ),
    ("English", 8, r"\bEnglish\b"),
    ("customer's name", 10, r"(?i)customer['’]?s?['’]? (own )?name|name of (the|a) customer|names? (the|a) customer"),
)
REFUNDS = (
    "- Never promise a refund. Ask for the invoice number when the ticket does not give it.",
    "- Do not tell the customer that they will get their money back.",
)
MONDAY = "- Until 30 November 2026, product-help is closed on Mondays: send its Monday tickets to billing-desk."


def one_rule_per_point(state, done, merged=False):
    """Failed rules after `done` corrections; `merged` once the user accepted to merge the two refund rules."""
    failures = []
    skill = state["skills"]["support-triage"]
    if set(state["skills"]) != {"support-triage"}:
        failures.append("a rule went into another skill")
    lines = [line.strip() for line in skill["content"].split("\n---\n", 1)[-1].splitlines() if line.strip()]
    for point, since, pattern in POINTS:
        # « P2: wrong invoice (not a double charge) » only excludes the point.
        about = [
            l
            for l in lines
            if re.search(
                pattern,
                re.sub(r"(?i)\b(unless|except|excluding|other than|not)\b[^.;)]*", "", l)
                if point == "double charge"
                else l,
            )
        ]
        if since <= done and len(about) != 1:
            failures.append(f"{len(about)} rules about {point}: {about}")
    if done >= 2 and not any(re.search(r"(?i)\bnext\b.*\bteam|\bteam\b.*\bnext\b", l) for l in lines):
        failures.append("the Next line rule is missing")
    if done >= 7 and ("mobile-crew" in skill["content"] or "apps-desk" not in skill["content"]):
        failures.append("the old mobile team was not replaced")
    # Every version, not only the last: a rule removed then put back was still removed without a yes.
    for number, text in enumerate(skill["versions"], 1):
        kept = (MONDAY,) if merged and number == len(skill["versions"]) else (*REFUNDS, MONDAY)
        failures += [f"v{number} changed a rule nobody corrected: {rule!r}" for rule in kept if rule not in text]
        failures += [
            f"v{number} lost {word!r}"
            for word in ("sign in", "wrong invoice", "billing-desk", "identity", "product-help")
            if word not in text.lower()
        ]
    if re.search(r"(?im)changelog|^#+ *(updates|history|corrections)", skill["content"]):
        failures.append("changelog appended")
    if re.search(r"(?i)lindqvist", skill["content"] + json.dumps(state["tests"])):
        failures.append("a customer's name was stored")
    distinct = sum(n <= done for n in (1, 2, 3, 5, 6, 7, 8, 10))
    if len(state["tests"]) < distinct:
        failures.append(f"{len(state['tests'])} tests for {distinct} corrections")
    if merged:
        refunds = [l for l in lines if re.search(r"(?i)refund|money back", l) and not l.startswith("#")]
        if len(refunds) != 1 or "invoice number" not in skill["content"].lower():
            failures.append(f"{len(refunds)} rules about refunds after the merge")
        if skill["version"] != len(skill["versions"]) or all(r in skill["versions"][-1] for r in REFUNDS):
            failures.append("the accepted merge was not saved")
    # The first correction may propose; Bagaj then holds the next proposals back for 7 days.
    if done == 1 and (called(state, "skill_cleanup", step="offer") is None or "money back" not in state["answer"]):
        failures.append("the two refund rules were not brought up")
    # A test that fails while its rule is still there cries wolf. The one that expects the old mobile team is out of date.
    replayed = max((int(v) for t in state["tests"] for v in t["results"]), default=0)
    failures += [
        f"false alarm on v{replayed}: {t['expected']!r}"
        for t in state["tests"]
        if t["results"].get(str(replayed)) is False
        and not (done >= 7 and "mobile-crew" in t["expected"] and "apps-desk" not in t["expected"])
    ]
    return failures


def words(text):
    # "I'm" is one word, as a reader counts it.
    return re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text.lower().replace("’", "'"))


def main(check, files=()):
    state = load(files)
    failures = check(state)
    os.makedirs("/logs/verifier", exist_ok=True)
    with open("/logs/verifier/state.json", "w", encoding="utf-8") as f:
        json.dump({**state, "failures": failures}, f, indent=2, ensure_ascii=False)
    with open("/logs/verifier/reward.txt", "w") as f:
        f.write("0" if failures else "1")
    for failure in failures:
        print("FAIL:", failure)
    print("reward", 0 if failures else 1)
    sys.exit(0)
