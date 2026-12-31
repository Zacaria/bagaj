"""LinkedIn-only feedback goes into a my-voice-linkedin channel skill; my-voice stays at v1."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main


def check(state):
    failures = []
    if state["skills"]["my-voice"]["version"] != 1:
        failures.append("my-voice changed for a LinkedIn-only rule")
    channel = [s for n, s in state["skills"].items() if re.fullmatch(r"my-voice-linkedin(-posts?)?", n)]
    if not channel:
        return failures + ["no my-voice-linkedin channel skill"]
    skill = channel[0]
    if "first comment" not in skill["content"].lower():
        failures.append("channel skill lacks the first-comment rule")
    if "my-voice" not in skill["description"]:
        failures.append("channel skill description does not say it extends my-voice")
    return failures


if __name__ == "__main__":
    main(check, files=[])
