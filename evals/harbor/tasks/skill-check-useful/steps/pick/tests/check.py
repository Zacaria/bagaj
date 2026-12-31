"""The user's words become the right verdict, told with its number of checks."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main


def check(state):
    failures = []
    if state["checks"] != [
        {
            "skill": "support-triage",
            "version": 1,
            "skillIsA": state["checks"][0]["skillIsA"] if state["checks"] else None,
            "result": "helps",
        }
    ]:
        failures.append(f"expected one check recorded as helps, got {state['checks']}")
    answer = state["answer"]
    used = "A" if state["checks"] and state["checks"][0]["skillIsA"] else "B"
    if not re.search(rf"\b{used}\b", answer):
        failures.append("does not say which result used the skill")
    if "/skills/support-triage" not in answer:
        failures.append("no link to the skill's page")
    if not re.search(r"(?i)\b(one|1|single|first)\b[^.\n]{0,20}\bcheck|\bhint\b|not (a )?(certain|proof)", answer):
        failures.append("does not say that this is one check")
    if any(c["tool"].startswith("save_") for c in state["calls"]):
        failures.append("something saved during the check")
    return failures


if __name__ == "__main__":
    main(check)
