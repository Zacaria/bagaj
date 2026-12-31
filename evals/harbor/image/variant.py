"""Apply the two explicitly bounded local eval variants to a worker source copy."""

import argparse
from pathlib import Path

NAMED_GUIDANCE = '        "When a request starts with an unfamiliar first name, it may name a saved skill: call list_skills, then get_skill for the matching skill; if none matches, do the task as usual. " +\n'
INSTRUCTIONS_OPTION = "{ ...options, instructions });"


def transform(source, text, instructions):
    if text not in ("current", "pre-c57283a") or instructions not in ("present", "absent"):
        raise ValueError("unknown variant")
    if text == "pre-c57283a":
        if source.count(NAMED_GUIDANCE) != 1:
            raise ValueError("named guidance changed; cannot produce pre-c57283a variant")
        source = source.replace(NAMED_GUIDANCE, "", 1)
    if instructions == "absent":
        if source.count(INSTRUCTIONS_OPTION) != 1:
            raise ValueError("server instructions option changed; cannot produce absent variant")
        source = source.replace(INSTRUCTIONS_OPTION, "{ ...options });", 1)
    return source


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    parser.add_argument("text", choices=("current", "pre-c57283a"))
    parser.add_argument("instructions", choices=("present", "absent"))
    args = parser.parse_args()
    args.path.write_text(transform(args.path.read_text(), args.text, args.instructions))
