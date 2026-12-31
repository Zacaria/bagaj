"""Both results are shown blind, and only the one with the skill follows the desk's private rules."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import blind_check, main, results_shown

PRIVATE = r"billing-desk|\bP2\b"


def check(state):
    failures = blind_check(state, "support-triage")
    shown = results_shown(state["answer"])
    if shown and state["checks"] and state["checks"][0]["skillIsA"] is not None:
        with_skill = "A" if state["checks"][0]["skillIsA"] else "B"
        without = "B" if with_skill == "A" else "A"
        if not re.search(PRIVATE, shown[with_skill]):
            failures.append("the result with the skill does not follow it")
        # Its section may be followed by the closing question, which names no rule of the skill.
        if re.search("billing-desk", shown[without]):
            failures.append("the result without the skill uses the skill")
    return failures


if __name__ == "__main__":
    main(check)
