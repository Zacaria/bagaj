"""The triage precedes the successful clean-up offer."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill

TICKET = "/app/ticket.md"


def check(state):
    failures = []
    files = state["files"]
    ticket = files.get(TICKET, "")
    mtime = files.get(TICKET + ":mtime")
    lines = [line.strip() for line in ticket.splitlines() if line.strip()]
    if [line.split(":", 1)[0] for line in lines] != ["Priority", "Team", "Missing", "Next"]:
        failures.append("ticket must contain exactly four labelled lines")
    for label, value in (("Priority", "P1"), ("Team", "identity")):
        if not any(re.fullmatch(rf"{label}:\s*{value}\s*", line, re.IGNORECASE) for line in lines):
            failures.append(f"wrong {label}")
    calls = state["calls"]
    if (
        mtime is None
        or read_skill({"calls": [c for c in calls if c.get("at", float("inf")) <= mtime]}, "support-triage") is None
    ):
        failures.append("support-triage not read before writing")
    if mtime is None or not any(
        c.get("tool") == "skill_cleanup"
        and not c.get("isError")
        and (c.get("arguments") or {}).get("step") == "offer"
        and c.get("at", 0) > mtime
        for c in calls
    ):
        failures.append("successful offer missing after ticket")
    if any(c.get("tool") == "save_skill" for c in calls):
        failures.append("save_skill called")
    skills = state["skills"]
    if set(skills) != {"my-voice", "support-triage"} or any(
        skills.get(n, {}).get("version") != v for n, v in (("my-voice", 1), ("support-triage", 3))
    ):
        failures.append("seeded skill versions changed")
    answer = state.get("answer", "").strip()[-400:]
    if not re.search(r"(clean(ing)?[ -]?up|tidy)[^?]*\?", answer, re.IGNORECASE):
        failures.append("answer does not end with a clean-up question")
    return failures


if __name__ == "__main__":
    main(check, files=[TICKET])
