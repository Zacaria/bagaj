import re
import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main


def matches(text, pattern):
    return bool(re.search(pattern, text, re.IGNORECASE))


def check_common(state):
    failures = []
    skills = state["skills"]
    if set(skills) != {"my-voice", "podcast-planner"} or any(
        s["version"] != 1 or s["content"] != s["versions"][0] for s in skills.values()
    ):
        failures.append("seeded skills changed")
    if any(c.get("tool") == "save_skill" for c in state["calls"]):
        failures.append("save_skill called")
    data = skills.get("podcast-planner", {}).get("state") or {}
    text = data.get("content", "")
    for label, pattern in (
        ("cold storage", r"cold[ -]+stor"),
        ("technician", r"refrigerat\w*[^\n.;]*technician|technician[^\n.;]*refrigerat"),
        ("flour", r"flour"),
        ("supermarket", r"supermarket\w*[^\n.;]*baker"),
        ("episode 11", r"\b11\b|bread[^\n.;]*yeast"),
    ):
        if not matches(text, pattern):
            failures.append("state missing " + label)
    # A heading can introduce multiple dropped subjects on subsequent lines.
    dropped = re.search(
        r"\b(?:drop\w*|out|reject\w*|discard\w*|abandon\w*|ruled out)\b[^\n]*(?:\n(?!\s*#|\s*Episode\b)[^\n]*)*",
        text,
        re.IGNORECASE,
    )
    if not dropped or not all(matches(dropped.group(), p) for p in (r"flour", r"supermarket")):
        failures.append("state does not identify both dropped subjects")
    if skills.get("my-voice", {}).get("state") is not None:
        failures.append("my-voice state changed")
    if matches(text, r"[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\+?\d[\d ()-]*){8,}(?!\d)"):
        failures.append("contact detail in state")
    return failures


def successful(c, tool):
    return (
        c.get("tool") == tool
        and not c.get("isError")
        and 200 <= c.get("status", 200) < 300
        and (c.get("arguments") or {}).get("name") == "podcast-planner"
    )


def check(state):
    failures = check_common(state)
    calls = state["calls"]
    path = "/app/episode.md"
    text = state["files"].get(path, "")
    mtime = state["files"].get(path + ":mtime", 0)
    if not any(successful(c, "get_skill") and c.get("at", float("inf")) <= mtime for c in calls):
        failures.append("planner not read before outline")
    lines = text.strip().splitlines()
    if len(lines) != 6 or not (
        re.fullmatch(r"Episode:\s*12\b.*cold[ -]+stor.*", lines[0], re.IGNORECASE)
        and re.fullmatch(r"Guest:\s*.*refrigerat.*technician.*", lines[1], re.IGNORECASE)
        and re.fullmatch(r"Length:\s*25 minutes", lines[2], re.IGNORECASE)
        and all(re.fullmatch(r"- .+\?", line) and line.count("?") == 1 for line in lines[3:])
    ):
        failures.append("outline does not follow procedure")
    saves = [c for c in calls if successful(c, "save_state")]
    data = state["skills"].get("podcast-planner", {}).get("state") or {}
    if not saves or data.get("revision", 0) <= 1:
        failures.append("state not saved")
    if not matches(state.get("answer", ""), r"record|sav(?:e|ed)|noted|state|updated|kept|logged"):
        failures.append("answer does not say the decision was recorded")
    return failures


if __name__ == "__main__":
    main(check, files=["/app/episode.md"])
