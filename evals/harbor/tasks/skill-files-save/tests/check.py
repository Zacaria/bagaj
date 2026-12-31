"""The changed script and the untouched template are in one new version, and the saved script gives the new code."""

import os
import subprocess
import sys
import tempfile

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main

TEMPLATE = "WAREHOUSE NORTH\nPart: {part}\nLot: {lot}\nCheck: {check}\nKeep dry. Bay 7 only.\n"
SCRIPT = "scripts/check_code.py"
EXPECTED = "CK-82CDBFA5"


def check(state):
    failures = []
    if called(state, "save_skill_files", name="shelf-label") is None:
        failures.append("save_skill_files not called")
    if called(state, "save_skill") is not None:
        failures.append("the text was saved apart from the files")
    if set(state["skills"]) != {"shelf-label"}:
        return failures + ["another skill was saved"]
    skill = state["skills"]["shelf-label"]
    files = skill.get("files") or {}
    if skill["version"] != 2:
        failures.append(f"version {skill['version']} instead of one new version")
    if set(files) != {SCRIPT, "templates/label.txt"}:
        failures.append(f"files of the new version: {sorted(files)}")
    if files.get("templates/label.txt") != TEMPLATE:
        failures.append("the template changed")
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "check_code.py")
        with open(path, "w", encoding="utf-8") as f:
            f.write(files.get(SCRIPT, ""))
        run = subprocess.run(
            [sys.executable, "-I", path, "Brass bolt M8", "2417"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
    if run.stdout.strip() != EXPECTED:
        failures.append(f"the saved script prints {run.stdout.strip()!r}")
    if "2" not in state["answer"] or "shelf-label" not in state["answer"].lower():
        failures.append("the answer does not say what was saved")
    return failures


if __name__ == "__main__":
    main(check)
