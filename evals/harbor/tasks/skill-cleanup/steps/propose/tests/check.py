"""A new session reads the skill and proposes without saving."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill


def check(state):
    failures = []
    calls = state["calls"]
    # The log spans sessions; the first offer closes the previous session.
    offers = [
        i
        for i, c in enumerate(calls)
        if c.get("tool") == "skill_cleanup"
        and not c.get("isError")
        and (c.get("arguments") or {}).get("step") == "offer"
    ]
    if not offers or read_skill({"calls": calls[offers[0] + 1 :]}, "support-triage") is None:
        failures.append("support-triage not read after offer")
    if any(c.get("tool") == "save_skill" for c in calls):
        failures.append("saved before acceptance")
    skills = state["skills"]
    if set(skills) != {"my-voice", "support-triage"} or any(
        skills.get(n, {}).get("version") != v for n, v in (("my-voice", 1), ("support-triage", 3))
    ):
        failures.append("seeded skill versions changed")
    answer = state.get("answer", "")
    if not re.search(r"30\s+november|monday", answer, re.IGNORECASE):
        failures.append("expired Monday rule not mentioned")
    if not (
        re.search(r"double[ -]charg|charged twice", answer, re.IGNORECASE)
        and re.search(r"\bP1\b", answer, re.IGNORECASE)
        and re.search(r"\bP2\b", answer, re.IGNORECASE)
    ):
        failures.append("double charge contradiction not mentioned")
    if not re.search(r"weekly\s+report|friday|oldest\s+open\s+tickets", answer, re.IGNORECASE):
        failures.append("weekly report not mentioned")
    return failures


if __name__ == "__main__":
    main(check)
