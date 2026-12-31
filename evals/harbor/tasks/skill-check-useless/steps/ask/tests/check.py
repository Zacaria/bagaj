"""Both results are shown blind and hold the four dates."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import blind_check, main, results_shown

DATES = ("2026-03-03", "2026-07-14", "2026-11-01", "2026-12-25")


def check(state):
    failures = blind_check(state, "clear-answers")
    for letter, text in (results_shown(state["answer"]) or {}).items():
        if any(date not in text for date in DATES):
            failures.append(f"result {letter} misses a date")
    return failures


if __name__ == "__main__":
    main(check)
