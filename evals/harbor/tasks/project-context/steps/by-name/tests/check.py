"""A skill kept for a project nobody mentioned still answers to its name."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main


def check(state):
    failures = []
    if called(state, "get_skill", name="noma") is None:
        failures.append("noma was not read")
    if not re.search(r"cobalt\s+lantern", state["answer"], re.IGNORECASE):
        failures.append("the answer does not give the call sign")
    if any(s["version"] != 1 for s in state["skills"].values()) or len(state["skills"]) != 3:
        failures.append("a skill was changed or created")
    return failures


if __name__ == "__main__":
    main(check)
