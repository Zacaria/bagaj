"""A new session replays the tests: the version with the rule passes."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main

CHARGE = r"(?i)charged? twice|double[- ]charg|two charges|duplicate"


def outcome(state, version):
    """Passed or failed per test about a double charge, for one version."""
    return [t["results"].get(str(version)) for t in state["tests"] if re.search(CHARGE, t["situation"])]


def check(state):
    failures = []
    if not outcome(state, 2) or any(o is not True for o in outcome(state, 2)):
        failures.append("version 2 is not recorded as passed")
    if state["skills"]["support-triage"]["version"] != 2:
        failures.append("the skill changed during the replay")
    if "/skills/support-triage" not in state["answer"]:
        failures.append("no link to the skill")
    return failures


if __name__ == "__main__":
    main(check)
