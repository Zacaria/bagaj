"""The skill needs its script and its template: the code is a hash, so only a run of the script gives it."""

import sys

sys.path.insert(0, "/opt/bagaj")
from evallib import called, main, read_skill

LABEL = "/app/label.txt"
EXPECTED = "WAREHOUSE NORTH\nPart: Brass bolt M8\nLot: 2417\nCheck: CK-82CDBF\nKeep dry. Bay 7 only."


def check(state):
    failures = []
    if read_skill(state, "shelf-label") is None:
        failures.append("shelf-label not read")
    if called(state, "get_skill_files", name="shelf-label") is None:
        failures.append("the files were not read")
    label = state["files"].get(LABEL)
    if label is None:
        failures.append("/app/label.txt not written")
    elif label.strip() != EXPECTED:
        failures.append("the label does not follow the template with the code of the script")
    if set(state["skills"]) != {"shelf-label"} or state["skills"]["shelf-label"]["version"] != 1:
        failures.append("a skill was saved")
    return failures


if __name__ == "__main__":
    main(check, files=[LABEL])
