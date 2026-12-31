"""Prints a Markdown table of Harbor jobs: one row per job, one column per task.

python3 -I report.py jobs/base-claude-code jobs/base-codex ...
Each saved run is re-graded with the current verifiers (state.json holds D1 and the transcript).
A cell is 1 (pass), 0 (fail) or E (no state: the trial raised), one per attempt; failures follow the table.
Cost per run: Harbor's estimate in dollars, or Copilot's own AI credits.
"""

import glob
import importlib.util
import json
import os
import re
import sys
import tomllib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "image"))
_checks = {}


def regrade(task, state):
    """Failures from the task's current verifier: a checker fix applies to saved runs without rerunning agents."""
    if task not in _checks:
        spec = importlib.util.spec_from_file_location(
            re.sub(r"\W", "_", task), os.path.join(HERE, "tasks", task, "tests", "check.py")
        )
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _checks[task] = mod.check
    return _checks[task](state)


def failures_of(task, trial):
    """Failed rules of a saved trial, every step included; None when a verifier left no state."""
    with open(os.path.join(HERE, "tasks", task, "task.toml"), "rb") as source:
        config = tomllib.load(source)
    failures = []
    for step in [os.path.join("steps", s["name"]) for s in config.get("steps", [])] or [""]:
        state = os.path.join(trial, step, "verifier", "state.json")
        if not os.path.exists(state):
            return None
        label = f"{os.path.basename(step)}: " if step else ""
        with open(state) as source:
            failures += [label + f for f in regrade(os.path.join(task, step).rstrip("/"), json.load(source))]
    return failures


TASKS = [
    "create-voice",
    "write-post",
    "feedback-new-version",
    "channel-feedback",
    "excerpts-off",
    "support-procedure",
    "skill-cleanup",
    "skill-state",
    "skill-files",
    "skill-files-save",
    "agent-by-name",
    "project-context",
    "correction-test",
    "ten-corrections",
    "skill-check-useful",
    "skill-check-useless",
    "skill-check-loaded",
]


def cost_of(result):
    """Harbor's dollar estimate: on the trial, or summed over its steps."""
    parts = result.get("step_results") or [result]
    costs = [(p.get("agent_result") or {}).get("cost_usd") for p in parts]
    return sum(c for c in costs if c is not None) if any(c is not None for c in costs) else None


def trials(job):
    for d in sorted(glob.glob(os.path.join(job, "*", ""))):
        result = os.path.join(d, "result.json")
        if not os.path.exists(result):
            continue
        with open(result) as source:
            r = json.load(source)
        usage = os.path.join(d, "agent", "copilot-usage.json")
        credits = None
        if os.path.exists(usage):
            with open(usage) as source:
                credits = json.load(source).get("totalNanoAiu", 0) / 1e9
        task = os.path.basename(d.rstrip("/")).split("__")[0]
        failures = failures_of(task, d)
        yield {
            "task": task,
            "reward": "E" if failures is None else "0" if failures else "1",
            "failures": failures or [],
            "cost": cost_of(r),
            "credits": credits,
        }


def main(jobs):
    print("| job | " + " | ".join(TASKS) + " | score | cost/run |")
    print("|---" * (len(TASKS) + 3) + "|")
    notes = []
    for job in jobs:
        runs = {}
        for t in trials(job):
            runs.setdefault(t["task"], []).append(t)
        cells, score, costs, credits = [], 0, [], []
        for task in TASKS:
            rs = runs.get(task, [])
            cells.append("/".join(r["reward"] for r in rs) or "-")
            score += sum(r["reward"] == "1" for r in rs)
            costs += [r["cost"] for r in rs if r["cost"] is not None]
            credits += [r["credits"] for r in rs if r["credits"] is not None]
            for r in rs:
                for f in r["failures"]:
                    notes.append(f"- {os.path.basename(job)} · {task}: {f}")
        n = sum(len(v) for v in runs.values())
        cost = f"${sum(costs) / len(costs):.2f}" if costs else "n/a"
        if credits:  # Copilot bills AI credits, not dollars
            cost = f"{sum(credits) / len(credits):.2f} AI credits"
        print(f"| {os.path.basename(job)} | " + " | ".join(cells) + f" | {score}/{n} | {cost} |")
    if notes:
        print()
        print("\n".join(notes))


if __name__ == "__main__":
    main(sys.argv[1:])
