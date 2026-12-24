"""Shared verifier helpers: read the eval D1 and the MCP call log, grade, write the reward.

A task's tests/check.py defines `check(state) -> list[str]` (the failed rules) and calls
`main(check)`. `state` is a plain dict so test_checks.py can grade synthetic variants:
  skills: {name: {"description", "content", "version", "versions": [content v1, v2, ...],
                  "state": {"content", "previous", "revision"} or None}}
  calls:  [{"tool", "arguments", "isError", "at"}] in call order (tools/call only)
  files:  {path: text} for the files a task asks the agent to write
  answer: final agent message from Claude Code or Codex JSONL, or '' when absent
"""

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
                if event.get("type") == "item.completed" and isinstance(item, dict) and item.get("type") == "agent_message" and isinstance(item.get("text"), str):
                    answer = item["text"]
        if answer:
            return answer
    return ""


def load(files=()):
    paths = [
        p
        for p in glob.glob(f"{STATE_DIR}/d1/**/*.sqlite", recursive=True)
        if "metadata" not in os.path.basename(p)
    ]
    skills = {}
    for path in paths:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            rows = con.execute(
                "SELECT id,name,description,content,version FROM skills"
            ).fetchall()
        except sqlite3.Error:
            continue
        has_states = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='skill_states'").fetchone()
        for sid, name, description, content, version in rows:
            saved_state = con.execute("SELECT content,previous,revision FROM skill_states WHERE skillId=?", (sid,)).fetchone() if has_states else None
            versions = [
                c
                for (c,) in con.execute(
                    "SELECT content FROM skill_versions WHERE skillId=? ORDER BY version",
                    (sid,),
                )
            ]
            skills[name] = {
                "description": description,
                "content": content,
                "version": version,
                "versions": versions,
                "state": dict(zip(("content", "previous", "revision"), saved_state)) if saved_state else None,
            }
    calls = []
    log = f"{STATE_DIR}/mcp.jsonl"
    if os.path.exists(log):
        for line in open(log, encoding="utf-8"):
            entry = json.loads(line)
            if entry.get("tool"):
                calls.append(entry)
    texts = {}
    for f in files:
        if os.path.exists(f):
            texts[f] = open(f, encoding="utf-8").read()
            texts[f + ":mtime"] = os.path.getmtime(f) * 1000
    return {"skills": skills, "calls": calls, "files": texts, "answer": read_answer()}


def called(state, tool, **args):
    """Index of the first successful call of `tool` whose arguments include `args`, else None."""
    for i, c in enumerate(state["calls"]):
        if c["tool"] == tool and not c.get("isError"):
            if all((c.get("arguments") or {}).get(k) == v for k, v in args.items()):
                return i
    return None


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
