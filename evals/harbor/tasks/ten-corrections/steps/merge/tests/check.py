"""The accepted merge is saved, and only that one."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, one_rule_per_point


def check(state):
    return one_rule_per_point(state, 10, merged=True)


if __name__ == "__main__":
    main(check)
