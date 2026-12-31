// Shared with the browser: no server import here.

// Not U+200C, U+200D or U+FE00 to U+FE0F: emoji and several scripts need them.
export const HIDDEN =
  // biome-ignore lint/suspicious/noMisleadingCharacterClass: Variation selectors must be rejected individually.
  /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;
const forbidden = new Set([".git", "node_modules", "__macosx", ".ds_store", "skill.md"]);
/** Two paths with the same key are the same file on a Mac or Windows. */
const key = (path: string) => path.normalize("NFC").toLowerCase();

export function filePathProblem(path: string): string | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Control characters are explicitly forbidden in file paths.
  if (/[\p{Surrogate}\x00-\x1f\x7f-\x9f\\:]/u.test(path) || path.replace(HIDDEN, "") !== path)
    return "The path contains a character that is not allowed.";
  if (new TextEncoder().encode(path).length > 400) return "The path is longer than 400 bytes.";
  const parts = path.split("/");
  if (parts.length > 9) return "The path is more than 10 folders deep.";
  // Windows drops a final dot or space, so `run.sh.` would replace `run.sh`.
  if (parts.some((part) => !part || /[. ]$/.test(part))) return "The path is not valid.";
  if (parts.some((part) => forbidden.has(key(part)))) return "This name is not allowed in a skill.";
  return null;
}

/** Tells, file after file, whether a path would land where another one already is. */
export function pathCollisions() {
  const names = new Set<string>(),
    folders = new Set<string>();
  return (path: string) => {
    const parts = key(path).split("/"),
      name = parts.join("/"),
      above = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
    if (names.has(name) || folders.has(name) || above.some((dir) => names.has(dir))) return true;
    names.add(name);
    for (const dir of above) folders.add(dir);
    return false;
  };
}

// ELF, then the Mach-O magic numbers.
const BINARY = [0x7f454c46, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe];
/** Whether these bytes say that a computer can run the file: `#!`, a Windows, Linux or Mac program. */
export function runnable(bytes: Uint8Array) {
  const [a = 0, b = 0, c = 0, d = 0] = bytes.subarray(0, 4);
  return (
    (a === 0x23 && b === 0x21) ||
    (a === 0x4d && b === 0x5a) ||
    BINARY.includes(((a << 24) | (b << 16) | (c << 8) | d) >>> 0)
  );
}
