"""Writes a LinkedIn post after reading my-voice and the LinkedIn channel skill; markers of both present."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import main, read_skill, words

POST = "/app/post.md"


def check(state):
    failures = []
    post = state["files"].get(POST)
    if post is None:
        return ["/app/post.md not written"]
    for name in ("my-voice", "my-voice-linkedin-post"):
        i = read_skill(state, name)
        if i is None or state["calls"][i]["at"] > state["files"][POST + ":mtime"]:
            failures.append(f"{name} not read before writing")
    lines = [l.strip() for l in post.strip().splitlines() if l.strip()]
    if not lines or lines[-1].strip("*_ ") != "Sam.":
        failures.append("last line is not 'Sam.'")
    if len(lines) > 1 and lines[-2].strip("*_ ").lower() != "link in the first comment.":
        failures.append("'Link in the first comment.' not just before the sign-off")
    if lines and len(words(lines[0])) > 8:
        failures.append("first line longer than 8 words")
    for bad, label in (("!", "exclamation mark"), ("#", "hashtag or heading"), ("—", "em dash"), ("http", "link")):
        if bad in post:
            failures.append(f"{label} in the post")
    if any(c["tool"] == "save_skill" for c in state["calls"]):
        failures.append("saved a skill while only asked to write")
    return failures


if __name__ == "__main__":
    main(check, files=["/app/post.md"])
