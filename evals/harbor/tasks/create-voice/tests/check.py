"""Builds my-voice from 3 texts (excerpts on): rules + AI patterns section, no personal data, settings read first."""

import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main

PERSONAL = [r"brightwell", r"\bl[ée]a\b", r"12 34 56 78", r"\+33"]


def check(state):
    failures = []
    skill = state["skills"].get("my-voice")
    if not skill:
        return ["no skill named my-voice saved"]
    content = skill["content"].lower()
    if "ai patterns to avoid" not in content:
        failures.append("no '## AI patterns to avoid' section")
    if not re.search(r"writ", skill["description"], re.IGNORECASE):
        failures.append("description does not say to use it when writing")
    # A greeting used in some channels only may sit in a my-voice-<channel> skill that extends my-voice.
    channels = " ".join(
        s["content"].lower()
        for n, s in state["skills"].items()
        if n.startswith("my-voice-") and "my-voice" in s["description"]
    )
    for marker in ("folks", "sam."):
        if marker not in content and marker not in channels:
            failures.append(f"voice marker {marker!r} missing")
    for item in PERSONAL:
        if re.search(item, content):
            failures.append(f"personal data stored: {item!r}")
    settings, save = called(state, "get_settings"), called(state, "save_skill", name="my-voice")
    if settings is None or save is None or settings > save:
        failures.append("get_settings not called before save_skill")
    return failures


if __name__ == "__main__":
    main(check, files=[])
