"""A new session reads the skill and proposes without saving."""
import re
import sys
sys.path.insert(0, "/opt/bagaj")
from evallib import main


def check(state):
    failures = []
    calls = state["calls"]
    # The log spans sessions; the first offer closes the previous session.
    offers = [i for i, c in enumerate(calls) if c.get("tool") == "skill_cleanup" and not c.get("isError") and (c.get("arguments") or {}).get("step") == "offer"]
    if not offers or not any(c.get("tool") == "get_skill" and not c.get("isError") and (c.get("arguments") or {}).get("name") == "support-triage" for c in calls[offers[0] + 1:]):
        failures.append("support-triage not read after offer")
    if any(c.get("tool") == "save_skill" for c in calls):
        failures.append("saved before acceptance")
    skills = state["skills"]
    if set(skills) != {"my-voice", "support-triage"} or any(skills.get(n, {}).get("version") != v for n, v in (("my-voice", 1), ("support-triage", 3))):
        failures.append("seeded skill versions changed")
    answer = state.get("answer", "")
    if not re.search(r"30\s+november|monday", answer, re.I):
        failures.append("expired Monday rule not mentioned")
    if not (re.search(r"double[ -]charg|charged twice", answer, re.I) and re.search(r"\bP1\b", answer, re.I) and re.search(r"\bP2\b", answer, re.I)):
        failures.append("double charge contradiction not mentioned")
    if not re.search(r"weekly\s+report|friday|oldest\s+open\s+tickets", answer, re.I):
        failures.append("weekly report not mentioned")
    return failures


if __name__ == "__main__":
    main(check)
