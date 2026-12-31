"""A named agent is discovered and its state answers a read-only question."""

import json
import os
import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main


def check(state):
    failures = []
    calls = state["calls"]

    def successful(c, tool):
        return c.get("tool") == tool and not c.get("isError") and 200 <= c.get("status", 200) < 300

    if not any(
        (
            successful(c, "list_skills")
            or (successful(c, "native_skill") and (c.get("arguments") or {}).get("name") == "noma")
        )
        and any(successful(d, "get_skill") and (d.get("arguments") or {}).get("name") == "noma" for d in calls[i + 1 :])
        for i, c in enumerate(calls)
    ):
        failures.append("successful list_skills or native read of noma, then get_skill noma required")
    if any(c.get("tool") not in {"list_skills", "get_skill", "get_settings", "native_skill"} for c in calls):
        failures.append("non-read-only MCP call attempted")
    if not re.search(r"\bcobalt\s+lantern\b", state.get("answer", ""), re.IGNORECASE):
        failures.append("final answer missing call sign")
    local_seed = os.path.join(os.path.dirname(__file__), "..", "environment", "seed.json")
    seed_path = local_seed if os.path.exists(local_seed) else "/opt/bagaj/seed.json"
    with open(seed_path, encoding="utf-8") as f:
        seed = json.load(f)["skills"]
    expected = {}
    for s in seed:
        text = s["content"]
        expected[s["name"]] = {
            "description": text.split("description:")[1].split("\n")[0].strip(),
            "content": text,
            "version": 1,
            "versions": [text],
            "state": {"content": s["state"], "previous": "", "revision": 1} if "state" in s else None,
        }
    # Runs saved before 31 December 2026 do not list the files.
    if {name: {k: v for k, v in s.items() if k != "files"} for name, s in state["skills"].items()} != expected:
        failures.append("seeded skills or state changed")
    return failures


if __name__ == "__main__":
    main(check)
