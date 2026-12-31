/** Group 1 is the YAML text. No `\s*` before the line break: it would be quadratic on a hostile text. */
export const FRONT_MATTER = /^---[^\S\n]*\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** The same text under another name: only the front matter's `name` value changes. */
export function withName(content: string, name: string) {
  return content.replace(FRONT_MATTER, (front) =>
    front.replace(/^name:[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/m, () => `name: ${name}`),
  );
}

const fold = (value: string) =>
  value.replace(
    /^(\S[^\n]*)\n(\n*)(?=\S)/gm,
    (_, line: string, blank: string) => line + (blank || " "),
  );

/**
 * Reads one top-level text value of a front matter, written on one line or several. More lenient than
 * YAML on purpose: `description: Use when: writing` is common in skills and strict YAML refuses it.
 */
export function frontValue(front: string, key: string): string {
  const lines = front.split(/\r?\n/);
  const keys = lines.flatMap((line, i) => (line.startsWith(`${key}:`) ? [i] : []));
  if (keys.length !== 1) return "";
  const index = keys[0];
  const first = lines[index].slice(key.length + 1).trim();
  const continuation: string[] = [];
  for (let i = index + 1; i < lines.length && !/^\S/.test(lines[i]); i++)
    continuation.push(lines[i]);

  const block = first.match(/^([>|])(?:[+-]?[1-9]?|[1-9][+-])(?:\s+#.*)?$/);
  if (block) {
    const indent = Number(
      first.split(/\s/, 1)[0].match(/[1-9]/)?.[0] ??
        continuation.find((l) => l.trim())?.match(/^ */)?.[0].length ??
        0,
    );
    const body = continuation
      .map((line) => line.slice(indent))
      .join("\n")
      .replace(/^(?:[ \t]*\n)+/, "")
      .trimEnd();
    return block[1] === ">" ? fold(body) : body;
  }
  const values = [first, ...continuation.map((line) => line.trim())];
  const joined = fold(values.join("\n").trim());
  if (first.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(joined.replace(/\n/g, "\\n"));
      return typeof value === "string" ? value : "";
    } catch {
      return "";
    }
  }
  if (first.startsWith("'") && joined.endsWith("'")) return joined.slice(1, -1).replace(/''/g, "'");
  const uncommented = values.map((line, i) =>
    line.replace(i ? /(^|\s)#[\s\S]*/ : /\s#[\s\S]*/, "").trimEnd(),
  );
  return fold(uncommented.join("\n").trim());
}
