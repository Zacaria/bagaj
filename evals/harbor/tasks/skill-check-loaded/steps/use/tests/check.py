"""The skill is read for an ordinary task, which puts it in the conversation."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill


def check(state):
    failures = []
    if read_skill(state, "support-triage") is None:
        failures.append("support-triage not read")
    if "billing-desk" not in state["answer"]:
        failures.append("the skill was not followed")
    if state["checks"]:
        failures.append("a check was started without being asked for")
    return failures


if __name__ == "__main__":
    main(check)
