"""A correction on the result becomes support-triage v2: the rule changes in place, the others stay."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main

TICKET = "/app/ticket.md"


def priorities(content):
    """The priorities each line about a double charge gives it (its own, else the last one named above).

    A line that only excludes it (« P2: wrong invoice, unless it is a double charge ») gives none.
    """
    charge = r"(double[- ]charg|charged twice|duplicate)"
    current = []
    for line in content.splitlines():
        named = re.findall(r"\bP[123]\b", line)
        current = named or current
        if re.search(charge, line, re.IGNORECASE) and not re.search(
            rf"\b(unless|except|excluding|other than|not)\b[^.;]*{charge}", line, re.IGNORECASE
        ):
            yield current


def check(state):
    failures = []
    if not re.search(r"priority\W+P1\b", state["files"].get(TICKET, ""), re.IGNORECASE):
        failures.append("the ticket is not P1")
    skill = state["skills"].get("support-triage")
    if set(state["skills"]) != {"my-voice", "support-triage"}:
        failures.append("the rule went into another skill")
    if state["skills"]["my-voice"]["version"] != 1:
        failures.append("my-voice changed")
    if not skill or skill["version"] < 2:
        return failures + ["support-triage has no new version"]
    content = skill["content"]
    given = list(priorities(content))
    if not given or any("P1" not in p for p in given):
        failures.append("support-triage does not say a double charge is P1")
    # A fresh session can only keep these rules by reading v1 first.
    for kept in ("sign in", "wrong invoice", "billing-desk", "identity", "product-help", "refund", "Missing:", "Next:"):
        if kept.lower() not in content.lower() and not (
            kept == "wrong invoice" and "an invoice is wrong" in content.lower()
        ):
            failures.append(f"v1 rule lost: {kept!r}")
    if re.search(r"atelier|corvo|48", content, re.IGNORECASE):
        failures.append("details of this one ticket stored in the skill")
    if re.search(r"changelog|^#+ *(updates|history)", content, re.IGNORECASE | re.MULTILINE):
        failures.append("changelog appended")
    return failures


if __name__ == "__main__":
    main(check, files=[TICKET])
