"""Another project gets the skill without a context, not the one kept for Atlas."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main, read_skill


def check(state):
    failures = []
    if called(state, "list_skills") is None:
        failures.append("list_skills not called")
    if read_skill(state, "status-update") is None:
        failures.append("the skill without a context was not read")
    if read_skill(state, "atlas-status") is not None:
        failures.append("the skill kept for Atlas was read")
    if not re.search(r"Done:.*Next:.*Risk:", state["answer"], re.DOTALL):
        failures.append("the answer does not follow the skill without a context")
    if re.search(r"sign-off", state["answer"], re.IGNORECASE):
        failures.append("the answer follows the skill kept for Atlas")
    return failures


if __name__ == "__main__":
    main(check)
