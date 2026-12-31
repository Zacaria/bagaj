"""The correction changes the rule and is saved as one replayable test, without the details of this ticket."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main

CHARGE = r"(?i)charged? twice|double[- ]charg|two charges|duplicate"


def check(state):
    failures = []
    if state["skills"]["support-triage"]["version"] != 2:
        failures.append("the correction is not exactly one new version")
    tests = state["tests"]
    if not any(re.search(CHARGE, t["situation"]) and re.search(r"\bP1\b", t["expected"]) for t in tests):
        failures.append("no test for a double charge expecting P1")
    if any(re.search(r"\bP1\b", t["situation"]) for t in tests):
        failures.append("the situation gives the answer away")
    if re.search(r"(?i)\bin[eè]s\b|corvo|atelier|\b48\b", " ".join(t["situation"] + t["expected"] for t in tests)):
        failures.append("details of this one ticket stored in the test")
    if not re.search(r"\bP1\b", state["answer"]):
        failures.append("the triage is not corrected")
    return failures


if __name__ == "__main__":
    main(check)
