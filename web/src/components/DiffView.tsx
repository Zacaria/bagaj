import { motion, useReducedMotion } from "motion/react";
export function DiffView({ diff, reveal }: { diff: string; reveal?: boolean }) {
  const reduced = useReducedMotion();
  let old = 0,
    current = 0,
    added = 0;
  // Cut the file header by position: a changed line can start with "---" or "+++" too.
  const lines = diff
    .slice(diff.search(/^@@/m))
    .split("\n")
    .map((line, i) => {
      const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunk) {
        old = Number(hunk[1]);
        current = Number(hunk[2]);
        return { line, i, kind: "hunk", a: "", b: "" };
      }
      if (line.startsWith("+"))
        return { line, i, kind: "added", a: "", b: current++, addedIndex: added++ };
      if (line.startsWith("-")) return { line, i, kind: "removed", a: old++, b: "" };
      if (line.startsWith(" ")) return { line, i, kind: "context", a: old++, b: current++ };
      return { line, i, kind: "hunk", a: "", b: "" };
    });
  return (
    <section className="diff" aria-label="Changes">
      <div>
        {lines.map(({ line, i, kind, a, b, addedIndex }) => (
          <motion.div
            key={i}
            className={`diff-line ${kind}`}
            initial={
              reduced
                ? false
                : reveal !== undefined
                  ? kind === "added"
                    ? { opacity: 0 }
                    : false
                  : { opacity: 0, x: -4 }
            }
            animate={
              reveal !== undefined
                ? { opacity: reduced || kind !== "added" || reveal ? 1 : 0 }
                : { opacity: 1, x: 0 }
            }
            transition={
              reveal !== undefined
                ? { duration: 0.4, delay: reduced ? 0 : (addedIndex ?? 0) * 0.4 }
                : { duration: 0.14, delay: reduced ? 0 : Math.min(i * 0.012, 0.12) }
            }
          >
            <span className="line-number">{a}</span>
            <span className="line-number">{b}</span>
            <span>{line || " "}</span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
