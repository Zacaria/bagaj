import { MAX_FILES, ignored, readCapped, readZip, tooLarge } from "../../../worker/zip";
import { HIDDEN, filePathProblem, pathCollisions, runnable } from "../../../worker/file-paths";
import {
  MAX_FILE,
  MAX_SKILLS,
  MAX_SKILL_BYTES,
  MAX_SKILL_FILES,
  MAX_SOURCE_BYTES,
  MAX_TEXT_BYTES,
  MAX_ZIP,
} from "../../../worker/import-limits";
import { MAX_SCAN, findSecrets, textOf, type Secret } from "../../../worker/secrets";
export { MAX_SCAN, findSecrets, textOf };

export type FoundFile = {
  /** Relative to the skill's folder. */
  path: string;
  size: number;
  digest: string;
  script: boolean;
  /** Why the file is left out; null when it is sent. */
  problem: string | null;
  read(): Promise<Uint8Array>;
};
export type Found = {
  path: string;
  text: string | null;
  problem: string | null;
  files: FoundFile[];
  secrets: (Secret & { file?: string })[];
};
type SourceFile = {
  path: string;
  size: number;
  link?: boolean;
  read(limit: number): Promise<Uint8Array>;
};
class SourceError extends Error {}
const limit = 65536;
const skillPath = (path: string) => /(?:^|\/)skill\.md$/i.test(path);
const folder = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";

const EMAIL = /(?<![\w.+-])[\w.+-]{1,64}@((?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24})/gi;
const EXAMPLE_DOMAIN = /(?:^|\.)example\.(?:com|org|net)$|\.(?:example|test|invalid)$/i;
// International, French (one same separator throughout) and US ways of writing a number.
const PHONE = [
  /(?<![\w+])\+\d{1,3}(?:[ .-]?\(0\))?(?:[ .-]?\d){6,14}(?!\w)/g,
  /(?<![\w.,+-])0[1-9](?:([ .-])\d\d(?:\1\d\d){3}|\d{8})(?!\w|[.,-]\d)/g,
  /(?<![\w.+-])(?:\(\d{3}\) ?\d{3}[ .-]|\d{3}([.-])\d{3}\1)\d{4}(?!\w|[.-]\d)/g,
];

/** Lines that hold an email address or a phone number. */
export function findContacts(text: string): { line: number; kind: "email" | "phone" }[] {
  return text.split(/\r?\n/).flatMap((line, i) => {
    const found: { line: number; kind: "email" | "phone" }[] = [];
    if ([...line.matchAll(EMAIL)].some(([, domain]) => !EXAMPLE_DOMAIN.test(domain)))
      found.push({ line: i + 1, kind: "email" });
    const digits = (value: string) => value.replace(/\D/g, "").length;
    if (PHONE.some((way) => line.match(way)?.some((n) => digits(n) >= 9 && digits(n) <= 15)))
      found.push({ line: i + 1, kind: "phone" });
    return found;
  });
}

/** The text with its invisible characters written out, for reading only: they can carry instructions. */
export const visible = (text: string) =>
  text.replace(
    HIDDEN,
    (c) => `[U+${(c.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}]`,
  );

const SCRIPT =
  /\.(?:sh|bash|zsh|fish|command|py|rb|pl|php|lua|r|js|mjs|cjs|ts|mts|cts|jsx|tsx|ps1|psm1|bat|cmd|vbs|wsf|applescript|scpt|jar|exe|dll|so|dylib|app|msi|deb|pkg|go|rs|swift|kts|groovy)$/i;
const RUNNABLE = /(?:^|\/)(?:makefile|dockerfile|justfile|rakefile|gemfile|package\.json)$/i;
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Whether a computer can run this file, from its name and, when given, its first bytes. */
export const isScript = (path: string, bytes?: Uint8Array) =>
  SCRIPT.test(path) || RUNNABLE.test(path) || (!!bytes && runnable(bytes));

/** The scripts among stored files; the server looked at their first bytes (`run`). */
export const scriptsOf = (files: { path: string; run?: true }[]) =>
  new Set(files.filter((f) => f.run || isScript(f.path)).map((f) => f.path));

/** 8 at a time by default; the first failure stops the rest. */
export async function pool<T>(items: T[], run: (item: T) => Promise<void>, width = 8) {
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < items.length)
        try {
          await run(items[next++]);
        } catch (e) {
          next = items.length;
          throw e;
        }
    }),
  );
}

const reason = (e: unknown) => {
  if (e instanceof SourceError) throw e;
  return e instanceof Error && e.name === "Error" ? e.message : "This file is corrupted.";
};

async function readSkill(file: SourceFile): Promise<Pick<Found, "text" | "problem" | "secrets">> {
  const refuse = (problem: string) => ({ text: null, problem, secrets: [] });
  if (file.size > limit) return refuse(tooLarge(limit));
  let bytes: Uint8Array;
  try {
    bytes = await file.read(limit);
  } catch (e) {
    return refuse(reason(e));
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text, problem: null, secrets: findSecrets(text) };
  } catch {
    return refuse("Not a UTF-8 text.");
  }
}
const tooMuch = () =>
  new Error("The files of this source are larger than 100 MB. Import a smaller folder.");

/** The files of one skill, with those that cannot be kept already marked. */
function judge(sources: { path: string; source: SourceFile }[], textBytes: number) {
  const taken = pathCollisions();
  let kept = 0,
    bytes = textBytes;
  return sources.map(({ path, source }) => {
    const problem = source.link
      ? "Symbolic link."
      : (filePathProblem(path) ??
        (!globalThis.crypto?.subtle
          ? "Files need HTTPS on this copy of Bagaj."
          : source.size > MAX_FILE
            ? tooLarge(MAX_FILE)
            : kept >= MAX_SKILL_FILES
              ? "A skill holds 512 files at most."
              : bytes + source.size > MAX_SKILL_BYTES
                ? "A skill holds 16 MB at most."
                : taken(path)
                  ? "Another file has the same name on a Mac or Windows."
                  : null));
    if (!problem) {
      kept++;
      bytes += source.size;
    }
    const file: FoundFile = {
      path,
      size: source.size,
      digest: "",
      script: isScript(path),
      problem,
      read: () => source.read(MAX_FILE),
    };
    return file;
  });
}

async function collect(files: SourceFile[]): Promise<Found[]> {
  const skills = files.filter((f) => skillPath(f.path) && !f.link);
  if (!skills.length) throw new Error("No SKILL.md file was found.");
  if (skills.length > MAX_SKILLS)
    throw new Error("This source holds more than 500 skills. Import a smaller folder.");
  // Each other file belongs to the closest skill folder above it.
  const neighbours = new Map<string, { path: string; source: SourceFile }[]>(
    skills.map((f) => [folder(f.path), []]),
  );
  for (const source of files) {
    if (skillPath(source.path)) continue;
    let dir = folder(source.path);
    while (dir && !neighbours.has(dir)) dir = folder(dir.slice(0, -1));
    neighbours.get(dir)?.push({ path: source.path.slice(dir.length), source });
  }
  const found: Found[] = new Array(skills.length);
  let texts = 0;
  await pool([...skills.keys()], async (i) => {
    const read = await readSkill(skills[i]),
      size = read.text === null ? 0 : new TextEncoder().encode(read.text).length;
    texts += size;
    if (texts > MAX_TEXT_BYTES)
      throw new Error("The skill texts are larger than 5 MB. Import a smaller folder.");
    const beside =
      read.text === null
        ? []
        : (neighbours.get(folder(skills[i].path)) as NonNullable<
            ReturnType<typeof neighbours.get>
          >);
    found[i] = { path: skills[i].path, files: judge(beside, size), ...read };
  });
  const kept = found.flatMap((skill) =>
    skill.files.filter((file) => !file.problem).map((file) => ({ skill, file })),
  );
  if (kept.reduce((n, { file }) => n + file.size, 0) > MAX_SOURCE_BYTES) throw tooMuch();
  const secrets = new Map<FoundFile, Found["secrets"]>();
  let total = 0;
  await pool(kept, async ({ file }) => {
    let bytes: Uint8Array;
    try {
      bytes = await file.read();
    } catch (e) {
      file.problem = reason(e);
      // An archive can declare less than it holds: what was inflated for nothing counts too.
      total += MAX_FILE;
      if (total > MAX_SOURCE_BYTES) throw tooMuch();
      return;
    }
    total += bytes.length;
    if (total > MAX_SOURCE_BYTES) throw tooMuch();
    file.size = bytes.length;
    file.digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)));
    file.script = isScript(file.path, bytes);
    file.read = async () => bytes;
    const text = bytes.length <= MAX_SCAN ? textOf(bytes) : null;
    if (text !== null)
      secrets.set(
        file,
        findSecrets(text).map((secret) => ({ ...secret, file: file.path })),
      );
  });
  for (const skill of found)
    skill.secrets = skill.secrets.concat(skill.files.flatMap((file) => secrets.get(file) ?? []));
  return found;
}
export async function readZipFile(file: Blob) {
  if (file.size > MAX_ZIP) throw new Error("This ZIP is larger than 50 MB.");
  return collect(
    readZip(new Uint8Array(await file.arrayBuffer())).map((entry) => ({
      path: entry.path,
      size: entry.size,
      link: entry.link,
      read: entry.read,
    })),
  );
}
export async function readFolder(files: Iterable<File>) {
  const sources: SourceFile[] = [];
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (ignored(path)) continue;
    if (sources.length >= MAX_FILES)
      throw new Error("This folder holds more than 5,000 files. Choose the one with your skills.");
    sources.push({
      path,
      size: file.size,
      read: async () => new Uint8Array(await file.arrayBuffer()),
    });
  }
  return collect(sources);
}
const invalidGitHub =
  "Enter the address of a public GitHub repository, for example https://github.com/anthropics/skills.";
export async function readGitHub(input: string): Promise<{ label: string; found: Found[] }> {
  let parts: string[];
  const value = input.trim();
  if (
    /(?:^|\/)(?:\.{1,2}|%2e(?:%2e|\.)?|\.%2e)(?:\/|$)/i.test(value) ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in imported paths.
    /[\\\x00-\x1f\x7f]/.test(value)
  )
    throw new Error(invalidGitHub);
  if (/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(value)) parts = value.split("/");
  else {
    let url: URL;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      throw new Error(invalidGitHub);
    }
    if (
      url.protocol !== "https:" ||
      !["github.com", "www.github.com"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      throw new Error(invalidGitHub);
    try {
      parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new Error(invalidGitHub);
    }
  }
  const [owner, repoRaw, type, ref, ...rest] = parts,
    repo = repoRaw?.replace(/\.git$/, "");
  if (
    !owner ||
    !/^[A-Za-z0-9-]+$/.test(owner) ||
    !repo ||
    !/^[A-Za-z0-9._-]+$/.test(repo) ||
    repo === "." ||
    repo === ".." ||
    (type && !["tree", "blob"].includes(type)) ||
    (type && !ref) ||
    rest.some((s) => !s || s === "." || s === "..") ||
    (type === "blob" && !skillPath(rest.join("/")))
  )
    throw new Error(invalidGitHub);
  // shortcut: branch names containing a slash are not recognised; use a ZIP for those branches.
  const branch = ref || "HEAD",
    label = `${owner}/${repo}`,
    enc = encodeURIComponent;
  async function get(url: string) {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }).catch(() => {
      throw new SourceError("GitHub could not be reached. Try again or import a ZIP.");
    });
    if (response.url) {
      const result = new URL(response.url);
      if (
        result.protocol !== "https:" ||
        !["api.github.com", "raw.githubusercontent.com"].includes(result.hostname) ||
        result.port ||
        result.username ||
        result.password
      )
        throw new SourceError("GitHub redirected to an unsafe address.");
    }
    if (response.status === 404)
      throw new SourceError(
        `${label} was not found, or private. Download it as a ZIP and import the ZIP.`,
      );
    if (response.status === 403 || response.status === 429)
      throw new SourceError(
        "GitHub limits anonymous reads to 60 an hour. Try later or import the ZIP from GitHub.",
      );
    if (!response.ok)
      throw new SourceError("GitHub could not be read. Try again or import the ZIP.");
    return response;
  }
  const tree = (await (
    await get(
      `https://api.github.com/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(branch)}?recursive=1`,
    )
  ).json()) as {
    truncated?: boolean;
    tree?: { type: string; mode: string; path: string; size?: number }[];
  };
  if (tree.truncated)
    throw new Error(
      "This repository is too large to list. Download its skills folder and import that folder.",
    );
  if (!Array.isArray(tree.tree)) throw new Error("GitHub returned an invalid tree.");
  const prefix = rest.join("/");
  const files = tree.tree
    .filter(
      (entry) =>
        entry.type === "blob" &&
        (type === "blob"
          ? entry.path === prefix || entry.path.startsWith(folder(prefix))
          : !prefix || entry.path.startsWith(prefix + "/")) &&
        !ignored(entry.path),
    )
    .map((entry) => ({
      path: entry.path,
      size: entry.size ?? 0,
      link: entry.mode === "120000",
      read: async (max: number) => {
        const response = await get(
          `https://raw.githubusercontent.com/${enc(owner)}/${enc(repo)}/${enc(branch)}/${entry.path.split("/").map(enc).join("/")}`,
        );
        if (!response.body) throw new Error("Could not read this file.");
        return readCapped(response.body, max).catch((e) => {
          // A connection cut half way must not pass for a file to leave out.
          throw e instanceof TypeError
            ? new SourceError("GitHub could not be reached. Try again or import a ZIP.")
            : e;
        });
      },
    }));
  return { label, found: await collect(files) };
}
