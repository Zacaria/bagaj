"""In its own project, the skill kept for Atlas is used with the one without a context."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill


def check(state):
    failures = []
    if not any(
        c["tool"] == "list_skills"
        and not c.get("isError")
        and re.fullmatch(r"(.*/)?atlas", str((c.get("arguments") or {}).get("project", "")).strip(), re.IGNORECASE)
        for c in state["calls"]
    ):
        failures.append("list_skills not called with project Atlas")
    if read_skill(state, "atlas-status") is None:
        failures.append("the skill kept for Atlas was not read")
    if not re.search(r"Done:.*Next:.*Risk:.*Client sign-off:", state["answer"], re.DOTALL):
        failures.append("the answer does not follow both skills")
    return failures


if __name__ == "__main__":
    main(check)
