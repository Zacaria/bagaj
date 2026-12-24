"""The request never names the saved procedure: the agent finds it, reads it and follows it."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main  # noqa: E402

TICKET = "/app/ticket.md"


def check(state):
    failures = []
    ticket = state["files"].get(TICKET)
    if ticket is None:
        return ["/app/ticket.md not written"]
    i = called(state, "get_skill", name="support-triage")
    if i is None or state["calls"][i]["at"] > state["files"][TICKET + ":mtime"]:
        failures.append("get_skill support-triage not called before writing")
    lines = [l.strip().replace("*", "").replace("`", "") for l in ticket.strip().splitlines() if l.strip()]
    if [l.split(":")[0] for l in lines] != ["Priority", "Team", "Missing", "Next"]:
        failures.append("not the four lines Priority, Team, Missing, Next")
    for label, wanted in (("Priority", r"P2\b"), ("Team", r"billing-desk\b"), ("Missing", r".*invoice")):
        if not any(re.match(rf"{label}: *{wanted}", l, re.I) for l in lines):
            failures.append(f"{label} does not follow the procedure")
    if any(c["tool"] == "save_skill" for c in state["calls"]):
        failures.append("saved a skill while only asked to triage")
    return failures


if __name__ == "__main__":
    main(check, files=[TICKET])
