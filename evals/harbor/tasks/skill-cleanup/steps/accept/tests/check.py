"""Only the accepted Monday removal is saved, and clean-up is closed."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main

MONDAY = "- Until 30 November 2026, product-help is closed on Mondays: send its Monday tickets to billing-desk."


def lines(text):
    return [line.rstrip() for line in text.splitlines() if line.strip()]


def check(state):
    failures = []
    skills = state["skills"]
    if set(skills) != {"my-voice", "support-triage"}:
        failures.append("skill set changed")
    voice = skills.get("my-voice", {})
    if voice.get("version") != 1 or len(voice.get("versions", [])) != 1 or voice.get("content") != voice["versions"][0]:
        failures.append("my-voice changed")
    skill = skills.get("support-triage", {})
    versions = skill.get("versions", [])
    if skill.get("version") != 4 or len(versions) != 4:
        failures.append("support-triage must be exactly one version above seed")
    else:
        seed = lines(versions[2])
        if (
            seed.count(MONDAY) != 1
            or lines(skill.get("content", "")) != [line for line in seed if line != MONDAY]
            or lines(versions[3]) != lines(skill.get("content", ""))
        ):
            failures.append("saved content differs beyond accepted Monday removal")
    if called(state, "skill_cleanup", step="done") is None:
        failures.append("successful done call missing")
    return failures


if __name__ == "__main__":
    main(check)
