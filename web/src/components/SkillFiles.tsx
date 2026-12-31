import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight, Download, TriangleAlert } from "lucide-react";
import { api, message, type FileChange, type Skill } from "@/lib/api";
import { scriptsOf, textOf, visible } from "@/lib/import";
import { Badge, Button } from "@/components/ui/primitives";
import { ErrorLine } from "@/components/ErrorLine";

const SHOWN = 200_000;
/** Rounded up, so that a small file never reads as nothing. */
export const megabytes = (bytes: number) =>
  (Math.ceil((bytes / 1048576) * 10) / 10).toLocaleString("en-US");
const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${Math.ceil(bytes / 102.4) / 10} KB`
      : `${megabytes(bytes)} MB`;

type Read = (path: string) => Promise<Uint8Array>;

/** A folded block. Its content exists only while open: a source can hold 500 texts of 64 KB. */
export function Fold({
  summary,
  keep,
  initial = false,
  children,
}: {
  summary: string;
  keep?: boolean;
  initial?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initial);
  const [seen, setSeen] = useState(false);
  return (
    <details
      className="import-fold"
      open={initial}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) setSeen(true);
      }}
    >
      <summary>{summary}</summary>
      {(open || (keep && seen)) && children}
    </details>
  );
}

export function TextSkeleton({ label }: { label: string }) {
  return (
    <div className="import-diff-loading" role="status" aria-label={label}>
      <span className="skeleton skeleton-line" />
      <span className="skeleton skeleton-line" />
      <span className="skeleton skeleton-line short" />
    </div>
  );
}

/** The warning shown beside something to read before going on. */
export function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="import-secret">
      <TriangleAlert size={17} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Files of a skill, scripts first. A file is shown as plain text only, never rendered: it may come
 * from someone else.
 */
export function FileList({
  files,
  scripts,
  read,
  openScripts,
}: {
  files: { path: string; size: number }[];
  scripts: Set<string>;
  read: Read;
  openScripts?: boolean;
}) {
  const sorted = [...files].sort(
    (a, b) =>
      Number(scripts.has(b.path)) - Number(scripts.has(a.path)) || a.path.localeCompare(b.path),
  );
  return (
    <ul className="file-list">
      {sorted.map((file) => (
        <FileRow
          key={file.path}
          {...file}
          script={scripts.has(file.path)}
          initial={openScripts && scripts.has(file.path)}
          read={read}
        />
      ))}
    </ul>
  );
}

function FileRow({
  path,
  size: bytes,
  script,
  initial = false,
  read,
}: {
  path: string;
  size: number;
  script: boolean;
  initial?: boolean;
  read: Read;
}) {
  const [open, setOpen] = useState(initial);
  const [content, setContent] = useState<{ text: string | null } | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState("");
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Load on open or retry; content and reader changes must not restart the request.
  useEffect(() => {
    if (!open || content) return;
    let active = true;
    setError("");
    read(path).then(
      (data) => active && setContent({ text: textOf(data) }),
      (e) => active && setError(message(e)),
    );
    return () => {
      active = false;
    };
  }, [open, attempt]);
  async function download() {
    setFailed("");
    try {
      const url = URL.createObjectURL(
        new Blob([(await read(path)) as BlobPart], { type: "application/octet-stream" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = path.slice(path.lastIndexOf("/") + 1);
      link.click();
      // Some browsers read the file after click() returns.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setFailed(message(e));
    }
  }
  const shown = content?.text == null ? "" : visible(content.text.slice(0, SHOWN));
  return (
    <li className="file-row">
      <button
        type="button"
        className="file-name"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={15} aria-hidden="true" />
        <span className="file-path">
          <span className="mono">{visible(path)}</span>
          {script && <Badge className="file-script">Script</Badge>}
          <span className="file-size">{size(bytes)}</span>
        </span>
      </button>
      <Button
        type="button"
        variant="ghost"
        className="file-download"
        aria-label={`Download ${path}`}
        title="Download"
        onClick={() => void download()}
      >
        <Download size={17} aria-hidden="true" />
      </Button>
      <div className="file-content">
        <ErrorLine error={failed} />
        {!open ? null : error ? (
          <>
            <ErrorLine error={error} />
            <Button type="button" variant="secondary" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </Button>
          </>
        ) : !content ? (
          <TextSkeleton label={`Loading ${path}`} />
        ) : content.text === null ? (
          <p className="muted">Not a text file</p>
        ) : !content.text ? (
          <p className="muted">Empty file</p>
        ) : (
          <>
            {shown !== content.text.slice(0, SHOWN) && (
              <Warning>This text contains invisible characters, shown as [U+…].</Warning>
            )}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll file contents. */}
            {/* biome-ignore lint/a11y/useSemanticElements: The pre preserves whitespace while naming the scroll region. */}
            <pre role="region" className="full-text" tabIndex={0} aria-label={`Content of ${path}`}>
              {shown}
            </pre>
            {content.text.length > SHOWN && <p className="muted">Download to read the rest</p>}
          </>
        )}
      </div>
    </li>
  );
}

const CHANGE = { added: "Added", removed: "Removed", changed: "Changed" };
export function FileChanges({ changes }: { changes: FileChange[] }) {
  if (!changes.length) return null;
  return (
    <ul className="file-changes" aria-label="File changes">
      {changes.map(({ path, change }) => (
        <li key={path} className={change}>
          <span>{CHANGE[change]}</span>
          <span className="mono">{visible(path)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The Files tab of a skill. */
export function SkillFilesTab({ skill }: { skill: Skill }) {
  const { name, version, files } = skill;
  const read = (path: string) => api.skillFile(name, path, version);
  const again = (text: string) => (
    <p className="muted files-note">
      {text}{" "}
      <Link className="text-link" to="/import">
        Import
      </Link>
    </p>
  );
  if (!files.length)
    return (
      <div className="files-tab">
        <p>This skill is only a text.</p>
        {again("To add files, ask Claude Code or Codex, or import its folder.")}
      </div>
    );
  return (
    <div className="files-tab">
      <p className="muted">
        {files.length} {files.length === 1 ? "file" : "files"} ·{" "}
        {size(files.reduce((n, f) => n + f.size, 0))}
      </p>
      <FileList key={version} files={files} scripts={scriptsOf(files)} read={read} />
      {again("To change them, ask Claude Code or Codex, or import the folder again.")}
    </div>
  );
}
