"""After correction 1: one rule per corrected point, the rest of the skill untouched."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, one_rule_per_point


def check(state):
    return one_rule_per_point(state, 1)


if __name__ == "__main__":
    main(check)
