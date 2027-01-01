import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { motion } from "motion/react";
import { createTwoFilesPatch } from "diff";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { api, ApiError, message, type FileChange, type ImportItem, type Usage } from "@/lib/api";
import { pool, readFolder, readGitHub, readZipFile, visible, type Found } from "@/lib/import";
import { Button, Card, Input } from "@/components/ui/primitives";
import { DiffView } from "@/components/DiffView";
import { ErrorLine } from "@/components/ErrorLine";
import {
  FileChanges,
  FileList,
  Fold,
  megabytes,
  TextSkeleton,
  Warning,
} from "@/components/SkillFiles";
import { withName } from "../../worker/frontmatter";

type Choice = { take: boolean; mode: "skip" | "version" | "rename"; name: string };
export type Source = {
  label: string;
  /** A warning about where the texts come from; set when they are not the user's own. */
  note?: string;
  found: Found[];
  items: ImportItem[];
  usage: Usage | null;
};
export type Done = { created: number; updated: number; names: string[] };

const NAME = "[a-z0-9]+(?:-[a-z0-9]+)*";
export const validName = new RegExp(`^${NAME}$`);
const folders = "webkitdirectory" in document.createElement("input");
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// fetch() rejects with a TypeError when the network fails; its message means nothing to people.
export const problem = (e: unknown) =>
  e instanceof TypeError ? "Bagaj could not be reached. Try again." : message(e);
const defaultChoice = (found: Found, item: ImportItem): Choice => ({
  take: !found.secrets.length,
  mode: "skip",
  name: item.suggestion ?? "",
});

const sent = (found: Found) => found.files.filter((f) => !f.problem);
const listed = (found: Found) => sent(found).map(({ path, digest }) => ({ path, digest }));

/** One item per found skill, in the same order; unreadable files never reach the server. */
export async function preview(found: Found[]): Promise<ImportItem[]> {
  const { items } = await api.previewImport(
    found.flatMap((f) => (f.text === null ? [] : { content: f.text, files: listed(f) })),
  );
  let next = 0;
  return found.map((f) =>
    f.text === null
      ? {
          name: null,
          description: null,
          status: "invalid",
          version: null,
          suggestion: null,
          reason: f.problem,
        }
      : items[next++],
  );
}

const entrance = (i: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.18, delay: Math.min(i * 0.04, 0.2) },
});

export function ImportPage() {
  const [source, setSource] = useState<Source | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const zip = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  async function read(
    name: string,
    load: () => Promise<{ label: string; found: Found[] }>,
    note?: string,
  ) {
    setError("");
    setReading(name);
    try {
      const { label, found } = await load();
      const [items, usage] = await Promise.all([preview(found), api.usage().catch(() => null)]);
      setSource({ label, note, found, items, usage });
    } catch (e) {
      setError(problem(e));
    } finally {
      setReading("");
    }
  }
  function reset() {
    setSource(null);
    setDone(null);
  }
  const step = done ? "done" : source ? "preview" : reading ? "reading" : "choose";

  return (
    <div className="import-page">
      <Link className="back" to="/skills">
        <ArrowLeft size={15} /> Skills
      </Link>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Your collection</div>
          <h1>Import skills</h1>
          <p className="muted">
            Bring the skills you already have. You see everything before it is saved.
          </p>
        </div>
      </div>
      <motion.div
        key={step}
        initial={{ opacity: 0, y: 7 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        {done ? (
          <Success done={done} onMore={reset} />
        ) : source ? (
          <Review source={source} onReset={reset} onDone={setDone} />
        ) : reading ? (
          <div className="import-list" role="status" aria-busy="true">
            <p className="muted">Reading {reading}…</p>
            {[0, 1, 2].map((n) => (
              <div className="skill-card card import-row" key={n}>
                <span className="skeleton import-box" />
                <div className="skill-card-text">
                  <span className="skeleton skeleton-line short" />
                  <span className="skeleton skeleton-line" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Card className="import-source">
            <ErrorLine error={error} />
            <div className="import-buttons">
              <Button onClick={() => zip.current?.click()}>Choose a ZIP</Button>
              {folders && (
                <Button variant="secondary" onClick={() => folder.current?.click()}>
                  Choose a folder
                </Button>
              )}
              <input
                ref={zip}
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file)
                    void read(file.name, async () => ({
                      label: file.name,
                      found: await readZipFile(file),
                    }));
                }}
              />
              <input
                ref={folder}
                type="file"
                {...{ webkitdirectory: "" }}
                hidden
                onChange={(e) => {
                  // The list is live: copy it before the reset empties it.
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (!files.length) return;
                  const label = files[0].webkitRelativePath.split("/")[0] || "your folder";
                  void read(label, async () => ({ label, found: await readFolder(files) }));
                }}
              />
            </div>
            <form
              className="form-stack"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void read(
                  url.trim(),
                  () => readGitHub(url),
                  "Your AI will follow these texts. Read the ones you did not write.",
                );
              }}
            >
              {/* biome-ignore lint/a11y/noLabelWithoutControl: Input renders the nested native input. */}
              <label>
                Public GitHub repository
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://github.com/anthropics/skills"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                />
              </label>
              <div>
                <Button variant="secondary">Read the skills</Button>
              </div>
            </form>
            <p className="hint">Files are opened in your browser and sent only when you import.</p>
          </Card>
        )}
      </motion.div>
    </div>
  );
}

export function Review({
  source,
  back = "Choose another source",
  onReset,
  onDone,
}: {
  source: Source;
  back?: string;
  onReset: () => void;
  onDone: (done: Done) => void;
}) {
  const { label, note, found } = source;
  const [items, setItems] = useState(source.items);
  const [usage, setUsage] = useState(source.usage);
  const [choices, setChoices] = useState(() =>
    source.items.map((item, i) => defaultChoice(found[i], item)),
  );
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<{ file: number; of: number } | null>(null);
  const [failure, setFailure] = useState<{ text: string; code: string; names: string[] } | null>(
    null,
  );
  const overview = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    overview.current?.focus({ preventScroll: true });
  }, []);

  const rows = items.map((item, i) => ({ i, item, found: found[i], choice: choices[i] }));
  const of = (status: ImportItem["status"]) => rows.filter((row) => row.item.status === status);
  const conflicts = of("conflict"),
    fresh = of("new"),
    invalid = of("invalid"),
    identical = of("identical");
  /** The name a row will be saved under, or null when it is left out. */
  const finalName = ({ item, choice }: (typeof rows)[number]) =>
    item.status === "new"
      ? choice.take
        ? item.name
        : null
      : item.status !== "conflict" || choice.mode === "skip"
        ? null
        : choice.mode === "rename"
          ? choice.name
          : item.name;
  const selected = rows.flatMap((row) => {
    const name = finalName(row);
    return name === null ? [] : [{ row, name }];
  });
  const uses = new Map<string, number>();
  for (const { name } of selected) uses.set(name, (uses.get(name) ?? 0) + 1);
  const nameError = (row: (typeof rows)[number]) => {
    if (row.item.status !== "conflict" || row.choice.mode !== "rename") return "";
    const { name } = row.choice;
    if (name.length > 64 || !validName.test(name))
      return "Lowercase letters, numbers and single hyphens.";
    if ((uses.get(name) as number) > 1) return "This name is used twice in this import.";
    return failure?.code === "conflict" && failure.names.includes(name)
      ? "This name is already taken."
      : "";
  };
  const badName = conflicts.some((row) => nameError(row));
  const rejected = failure?.code === "limit_reached" ? failure.names : [];
  const left = selected.filter(({ name }) => rejected.includes(name));
  const limit = usage?.limits.skills ?? null;
  const after =
    (usage?.skills ?? 0) +
    selected.filter(({ row }) => !(row.item.status === "conflict" && row.choice.mode === "version"))
      .length;
  const all = [...conflicts, ...fresh].flatMap((row) => row.found.files);
  const out = all.filter((f) => f.problem).length;
  // Each content is sent and stored once, however many skills hold it.
  const uploads = [
    ...new Map(selected.flatMap(({ row }) => sent(row.found).map((f) => [f.digest, f]))).values(),
  ];
  const storage = usage?.limits.files ?? null;
  const stored = (usage?.files ?? 0) + uploads.reduce((n, f) => n + f.size, 0);
  const set = (i: number, change: Partial<Choice>) =>
    setChoices((all) => all.map((c, at) => (at === i ? { ...c, ...change } : c)));
  // Bulk actions never opt in a text that seems to hold a secret: that takes a choice on its row.
  const setAll = (mode: Choice["mode"]) =>
    setChoices((all) =>
      all.map((c, i) =>
        items[i].status !== "conflict" ||
        (mode !== "skip" && found[i].secrets.length > 0) ||
        (mode === "version" && items[i].version === null)
          ? c
          : { ...c, mode },
      ),
    );
  const tickAll = (take: boolean) =>
    setChoices((all) =>
      all.map((c, i) =>
        items[i].status === "new" ? { ...c, take: take && !found[i].secrets.length } : c,
      ),
    );

  async function save() {
    setBusy(true);
    setFailure(null);
    const skills = selected.map(({ row, name }) => ({
      name,
      content:
        name === row.item.name
          ? (row.found.text as string)
          : withName(row.found.text as string, name),
      version: row.choice.mode === "version" ? (row.item.version ?? 0) : 0,
      files: listed(row.found),
    }));
    try {
      let next = 0;
      const send = async (file: (typeof uploads)[number]) => {
        setSending({ file: ++next, of: uploads.length });
        await api.uploadFile(await file.read());
      };
      // The server holds a whole file, several times over, in 128 MB of memory.
      const large = (file: (typeof uploads)[number]) => file.size > 1024 * 1024;
      await pool(
        uploads.filter((file) => !large(file)),
        send,
      );
      await pool(uploads.filter(large), send, 2);
      setSending(null);
      const result = await api.importSkills(skills, `Imported from ${label}`.slice(0, 200));
      onDone({ ...result, names: skills.map((s) => s.name) });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setFailure({ text: problem(e), code, names: e instanceof ApiError ? e.names : [] });
      if (code === "conflict")
        try {
          const [next, fetched] = await Promise.all([
            preview(found),
            api.usage().catch(() => null),
          ]);
          setChoices((all) =>
            all.map((c, i) => {
              if (next[i].status !== items[i].status || next[i].version !== items[i].version)
                return defaultChoice(found[i], next[i]);
              // A suggested name the user never edited follows the new suggestion.
              return c.name === items[i].suggestion ? { ...c, name: next[i].suggestion ?? "" } : c;
            }),
          );
          setItems(next);
          setUsage(fetched);
        } catch (again) {
          setFailure({ text: problem(again), code: "", names: [] });
        }
    } finally {
      setSending(null);
      setBusy(false);
    }
  }

  const counts = [
    fresh.length && `${fresh.length} new`,
    conflicts.length && count(conflicts.length, "name conflict"),
    identical.length && `${identical.length} identical`,
    invalid.length && `${invalid.length} cannot be imported`,
  ].filter(Boolean);
  const mark = (row: (typeof rows)[number]) =>
    rejected.includes(finalName(row) ?? "") && (
      <p className="import-mark danger-text">Does not fit in your plan</p>
    );

  return (
    <>
      <div className="import-overview">
        <div>
          <h2 ref={overview} tabIndex={-1}>
            {label}
          </h2>
          <p className="muted">{counts.join(" · ")}</p>
          {all.length > 0 && (
            <p className="muted">
              {count(all.length - out, "file")}
              {out > 0 && ` · ${out} left out`}
            </p>
          )}
        </div>
        <Button variant="secondary" disabled={busy} onClick={onReset}>
          {back}
        </Button>
      </div>
      {note && <p className="import-note">{note}</p>}
      <fieldset className="import-groups" disabled={busy}>
        {conflicts.length > 0 && (
          <section>
            <h2>Name conflicts</h2>
            {conflicts.length > 1 && (
              // biome-ignore lint/a11y/useSemanticElements: ARIA group preserves the existing button layout without fieldset styling.
              <div className="import-buttons" role="group" aria-label="For all name conflicts">
                <span className="muted">For all:</span>
                <Button variant="secondary" onClick={() => setAll("skip")}>
                  Skip
                </Button>
                {conflicts.some((row) => row.item.version !== null) && (
                  <Button variant="secondary" onClick={() => setAll("version")}>
                    New version
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setAll("rename")}>
                  Other name
                </Button>
              </div>
            )}
            <ul className="import-list">
              {conflicts.map((row, at) => {
                const { i, item, choice } = row,
                  wrong = nameError(row);
                const option = (mode: Choice["mode"], text: ReactNode) => (
                  <label className="import-option">
                    <input
                      type="radio"
                      name={`choice-${i}`}
                      checked={choice.mode === mode}
                      onChange={() => set(i, { mode })}
                    />
                    <span>{text}</span>
                  </label>
                );
                return (
                  <motion.li className="card import-row" key={i} {...entrance(at)}>
                    <fieldset>
                      <legend className="mono">{item.name}</legend>
                      <p className="muted">
                        {item.version === null
                          ? item.reason
                          : "You already have a skill with this name."}
                      </p>
                      {option("skip", "Skip")}
                      {item.version !== null &&
                        option(
                          "version",
                          <>
                            Save as version {item.version + 1}
                            <small>The current version stays in the history.</small>
                          </>,
                        )}
                      {option("rename", "Import under another name")}
                      {choice.mode === "rename" && (
                        <div className="import-rename">
                          <Input
                            aria-label={`New name for ${item.name}`}
                            aria-invalid={!!wrong}
                            aria-describedby={wrong ? `wrong-${i}` : undefined}
                            value={choice.name}
                            onChange={(e) => set(i, { name: e.target.value })}
                            pattern={NAME}
                            maxLength={64}
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                          />
                          {wrong && (
                            <p className="danger-text" id={`wrong-${i}`} role="alert">
                              {wrong}
                            </p>
                          )}
                        </div>
                      )}
                    </fieldset>
                    {mark(row)}
                    <Secrets found={row.found} conflict />
                    {item.version !== null && (
                      <Fold summary="See what changes" keep key={item.version}>
                        <Changes name={item.name as string} found={row.found} />
                      </Fold>
                    )}
                    <Texts found={row.found} foreign={!!note} />
                  </motion.li>
                );
              })}
            </ul>
          </section>
        )}
        {fresh.length > 0 && (
          <section>
            <h2>New</h2>
            {fresh.length > 5 && (
              <div className="import-buttons">
                <Button variant="secondary" onClick={() => tickAll(true)}>
                  Select all
                </Button>
                <Button variant="secondary" onClick={() => tickAll(false)}>
                  Select none
                </Button>
              </div>
            )}
            <ul className="import-list">
              {fresh.map((row, at) => (
                <motion.li className="card import-row" key={row.i} {...entrance(at)}>
                  <label className="import-pick">
                    <input
                      type="checkbox"
                      aria-label={`Import ${row.item.name}`}
                      checked={row.choice.take}
                      onChange={(e) => set(row.i, { take: e.target.checked })}
                    />
                    <span>
                      <strong className="mono">{row.item.name}</strong>
                      <span className="muted">{visible(row.item.description ?? "")}</span>
                    </span>
                  </label>
                  {mark(row)}
                  <Secrets found={row.found} />
                  <Texts found={row.found} foreign={!!note} />
                </motion.li>
              ))}
            </ul>
          </section>
        )}
        {invalid.length > 0 && (
          <section>
            <h2>Cannot be imported</h2>
            <ul className="import-list">
              {invalid.map((row, at) => (
                <motion.li className="card import-row" key={row.i} {...entrance(at)}>
                  <strong className="mono">{row.item.name ?? row.found.path}</strong>
                  <p className="muted">{row.item.reason}</p>
                </motion.li>
              ))}
            </ul>
          </section>
        )}
      </fieldset>
      {identical.length > 0 && (
        <details className="import-fold import-identical">
          <summary>
            <h2>Identical ({identical.length})</h2>
          </summary>
          <p className="muted">Nothing to import</p>
          <ul className="mono">
            {identical.map((row) => (
              <li key={row.i}>{row.item.name}</li>
            ))}
          </ul>
        </details>
      )}
      {conflicts.length + fresh.length > 0 && (
        <div className="import-bar">
          {failure && (
            <div className="import-failure">
              <ErrorLine error={failure.text} />
            </div>
          )}
          {sending && (
            <div className="import-progress" role="status">
              <p>
                Sending file {sending.file} of {sending.of}…
              </p>
              <div className="plan-bar skeleton-bar">
                <div style={{ width: `${(sending.file / sending.of) * 100}%` }} />
              </div>
            </div>
          )}
          <div className="import-buttons">
            {left.length > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  for (const { row } of left) set(row.i, { take: false, mode: "skip" });
                  setFailure(null);
                }}
              >
                Leave out {left.length === 1 ? "this skill" : `these ${left.length} skills`}
              </Button>
            )}
            <Button disabled={busy || !selected.length || badName} onClick={() => void save()}>
              {busy ? "Importing…" : `Import ${count(selected.length, "skill")}`}
            </Button>
            {limit !== null && (
              <span className={after > limit ? "danger-text" : "muted"}>
                {after} of {limit} skills after this import
              </span>
            )}
            {storage !== null && all.length > 0 && (
              <span className={stored > storage ? "danger-text" : "muted"}>
                {megabytes(stored)} of {megabytes(storage)} MB of files
              </span>
            )}
            {badName && <span className="danger-text">Fix the name marked above.</span>}
          </div>
        </div>
      )}
    </>
  );
}

function Secrets({ found: { secrets }, conflict }: { found: Found; conflict?: boolean }) {
  if (!secrets.length) return null;
  const one = secrets.length === 1;
  const places = [...new Set(secrets.map((s) => s.file))];
  const where = (file?: string) => {
    const inside = secrets.filter((s) => s.file === file);
    const lines = inside.slice(0, 5).map((s) => s.line);
    const text =
      inside.length === 1
        ? `line ${lines[0]}`
        : inside.length > 5
          ? `lines ${lines.join(", ")} and ${inside.length - 5} more`
          : `lines ${lines.slice(0, -1).join(", ")} and ${lines.at(-1)}`;
    return file ? `${file}, ${text}` : text[0].toUpperCase() + text.slice(1);
  };
  const found = places.slice(0, 3).map(where).join("; ");
  return (
    <Warning>
      {found}
      {places.length > 3 && `; and ${places.length - 3} more files`}
      {one ? ` looks like a ${secrets[0].kind}.` : ": these look like keys or passwords."}{" "}
      {conflict
        ? `Remove ${one ? "it" : "them"}, or choose an import option to import the skill anyway.`
        : `Remove ${one ? "it" : "them"}, or tick the skill to import it anyway.`}
    </Warning>
  );
}

/** A skill's text as plain text, never as Markdown or HTML: it may come from someone else. */
export function SkillText({
  text,
  about = "",
  open,
}: {
  text: string;
  /** Shown beside the text, so checked for hidden characters too. */
  about?: string;
  open?: boolean;
}) {
  const shown = useMemo(() => visible(text), [text]);
  return (
    <>
      {(shown !== text || visible(about) !== about) && (
        <p className="import-secret">
          <TriangleAlert size={17} aria-hidden="true" />
          <span>This text contains invisible characters, shown as [U+…].</span>
        </p>
      )}
      <Fold summary="Read the text" initial={open}>
        {/* biome-ignore lint/a11y/useSemanticElements: The pre preserves whitespace while naming the scroll region. */}
        <pre
          role="region"
          className="full-text import-scroll"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this overflow region.
          tabIndex={0}
          aria-label="Text of the skill"
        >
          {shown}
        </pre>
      </Fold>
    </>
  );
}

/** The text of a skill and the files beside it. */
function Texts({ found, foreign }: { found: Found; foreign: boolean }) {
  const kept = sent(found),
    out = found.files.filter((f) => f.problem);
  const scripts = new Set(kept.filter((f) => f.script).map((f) => f.path));
  const them = scripts.size === 1 ? "it" : "them";
  return (
    <>
      {foreign && scripts.size > 0 && (
        <Warning>
          {count(scripts.size, "script")}. Your AI can run {them} on your computer: read {them}{" "}
          before you import.
        </Warning>
      )}
      <SkillText text={found.text ?? ""} />
      {kept.length > 0 && (
        <Fold summary={count(kept.length, "file")}>
          <FileList
            files={kept}
            scripts={scripts}
            read={(path) => (kept.find((f) => f.path === path) as (typeof kept)[number]).read()}
          />
        </Fold>
      )}
      {out.length > 0 && (
        <Fold summary={`${count(out.length, "file")} left out`}>
          <ul className="file-out">
            {out.slice(0, 50).map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Display-only rows may contain duplicate paths and hold no state.
              <li key={i}>
                <span className="mono">{visible(f.path)}</span>
                <span className="muted">{f.problem}</span>
              </li>
            ))}
          </ul>
          {out.length > 50 && <p className="muted">and {out.length - 50} more</p>}
        </Fold>
      )}
    </>
  );
}

/** What a new version would change, text and files. */
function Changes({ name, found }: { name: string; found: Found }) {
  const [changes, setChanges] = useState<{ diff: string; files: FileChange[] } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry intentionally triggers a new comparison.
  useEffect(() => {
    let active = true;
    setError("");
    api
      .skill(name)
      .then(({ skill }) => {
        const path = `${name}/SKILL.md`,
          text = found.text as string;
        const before = new Map(skill.files.map((f) => [f.path, f.digest]));
        const files: FileChange[] = sent(found).flatMap((f): FileChange[] =>
          before.get(f.path) === f.digest
            ? []
            : [{ path: f.path, change: before.has(f.path) ? "changed" : "added" }],
        );
        const kept = new Set(sent(found).map((f) => f.path));
        for (const file of skill.files)
          if (!kept.has(file.path)) files.push({ path: file.path, change: "removed" });
        if (active)
          setChanges({
            diff:
              skill.content === text
                ? ""
                : createTwoFilesPatch(
                    path,
                    path,
                    visible(skill.content),
                    visible(text),
                    "current",
                    "imported",
                  ),
            files,
          });
      })
      .catch((e) => {
        if (active) setError(problem(e));
      });
    return () => {
      active = false;
    };
  }, [name, found, retry]);
  if (error)
    return (
      <>
        <ErrorLine error={error} />
        <Button variant="secondary" onClick={() => setRetry(retry + 1)}>
          Try again
        </Button>
      </>
    );
  if (!changes) return <TextSkeleton label="Loading changes" />;
  return (
    <>
      {changes.diff ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the diff.
        <div className="import-scroll" tabIndex={0}>
          <DiffView diff={changes.diff} />
        </div>
      ) : (
        <p className="muted">Same text.</p>
      )}
      <FileChanges changes={changes.files} />
    </>
  );
}

export function Success({ done, onMore }: { done: Done; onMore?: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Card className="import-done">
      <h2 ref={heading} tabIndex={-1}>
        {count(done.created + done.updated, "skill")} imported
      </h2>
      <p className="muted">
        {[
          done.created && count(done.created, "new skill"),
          done.updated && count(done.updated, "new version"),
        ]
          .filter(Boolean)
          .join(", ")}
      </p>
      <ul className="mono">
        {done.names.map((name) => (
          <li key={name}>
            <Link to={`/skills/${encodeURIComponent(name)}`}>{name}</Link>
          </li>
        ))}
      </ul>
      <div className="import-buttons">
        <Link className="button button-primary" to="/skills">
          See my skills
        </Link>
        {onMore && (
          <Button variant="secondary" onClick={onMore}>
            Import more
          </Button>
        )}
      </div>
    </Card>
  );
}
