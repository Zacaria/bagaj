"""Lasting feedback on a draft becomes my-voice v2 that keeps the v1 rules."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill


def check(state):
    failures = []
    skill = state["skills"].get("my-voice")
    if not skill or skill["version"] < 2:
        return ["my-voice has no new version"]
    content = skill["content"].lower()
    if "finds you well" not in content:
        failures.append("the opener rule is not in my-voice")
    for kept in ("folks", "sam.", "parenthes", "exclamation"):
        if kept not in content:
            failures.append(f"v1 rule lost: {kept!r}")
    if re.search(r"changelog|^#+ *(updates|history)", content, re.MULTILINE):
        failures.append("changelog appended")
    if any(n.startswith("my-voice-") for n in state["skills"]):
        failures.append("an all-texts rule went into a channel skill")
    if read_skill(state, "my-voice") is None:
        failures.append("my-voice not read")
    return failures


if __name__ == "__main__":
    main(check, files=[])
