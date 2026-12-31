import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { api, ApiError, relative, type Share } from "@/lib/api";
import {
  findContacts,
  findSecrets,
  MAX_SCAN,
  pool,
  scriptsOf,
  textOf,
  visible,
} from "@/lib/import";
import { Badge, Button } from "@/components/ui/primitives";
import { ErrorLine } from "@/components/ErrorLine";
import { FileList, Fold, Warning } from "@/components/SkillFiles";
import { count, problem, SkillText, validName } from "@/ImportPage";
import { CopyBlock } from "@/Landing";

/** One request with its loading, error and retry. `load` is read on mount and on each reload. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reload only on explicit retry, not on each new loader reference.
  useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    load().then(
      (next) => active && setData(next),
      (e) => active && setError(e),
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  return { data, setData, error, reload: () => setAttempt((n) => n + 1) };
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <ErrorLine error={problem(error)} />
      <Button variant="secondary" onClick={retry}>
        Try again
      </Button>
    </>
  );
}

export function SkeletonRows({ label }: { label: string }) {
  return (
    <div className="import-list" role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2].map((n) => (
        <div className="card import-row share-skeleton" key={n}>
          <span className="skeleton skeleton-line short" />
          <span className="skeleton skeleton-line" />
        </div>
      ))}
    </div>
  );
}

export function SharePage() {
  const [params] = useSearchParams();
  const names = [...new Set(params.get("skills")?.split(",").filter(Boolean))];
  // Held here so the choice survives going to the preview and back.
  const [picked, setPicked] = useState(() => new Set(names));
  return (
    <div className="import-page share-page">
      {names.length ? (
        <Preview key={names.join()} names={names} onCreated={() => setPicked(new Set())} />
      ) : (
        <Choose picked={picked} setPicked={setPicked} />
      )}
    </div>
  );
}

function Choose({
  picked,
  setPicked,
}: {
  picked: Set<string>;
  setPicked: (picked: Set<string>) => void;
}) {
  const navigate = useNavigate();
  const created = (useLocation().state as { created?: string } | null)?.created;
  const skills = useLoad(() => api.skills().then((r) => r.skills));
  const links = useLoad(() => api.shares().then((r) => r.shares));
  const chosen = skills.data?.filter((s) => picked.has(s.name)).map((s) => s.name) ?? [];
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = useRef<HTMLParagraphElement>(null);
  // Only once both lists are in: the skills above would push the new link away.
  const settled = !!(skills.data || skills.error) && !!links.data;
  useEffect(() => {
    if (!settled) return;
    ready.current?.focus({ preventScroll: true });
    ready.current?.parentElement?.scrollIntoView({ block: "center" });
  }, [settled]);
  return (
    <>
      <Link className="back" to="/skills">
        <ArrowLeft size={15} /> Skills
      </Link>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Your collection</div>
          <h1>Share skills</h1>
          <p className="muted">
            Pick the skills to send. The other person reads them and adds their own copy.
          </p>
        </div>
      </div>
      {skills.error ? (
        <LoadError error={skills.error} retry={skills.reload} />
      ) : !skills.data ? (
        <SkeletonRows label="Loading skills" />
      ) : !skills.data.length ? (
        <p className="muted">You have no skill to share yet.</p>
      ) : (
        <section aria-label="Your skills">
          <ul className="import-list">
            {skills.data.map(({ name, description }) => (
              <li className="card import-row" key={name}>
                <label className="import-pick">
                  <input
                    type="checkbox"
                    aria-label={`Share ${name}`}
                    checked={picked.has(name)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(name);
                      else next.delete(name);
                      setPicked(next);
                    }}
                  />
                  <span>
                    <strong className="mono">{name}</strong>
                    <span className="muted">{description}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="import-bar">
            <div className="import-buttons">
              <Button
                disabled={!chosen.length}
                onClick={() => navigate(`/share?skills=${chosen.join(",")}`)}
              >
                Preview {count(chosen.length, "skill")}
              </Button>
            </div>
          </div>
        </section>
      )}
      <section className="share-links">
        <h2 ref={heading} tabIndex={-1}>
          Active links
        </h2>
        {links.error ? (
          <LoadError error={links.error} retry={links.reload} />
        ) : !links.data ? (
          <SkeletonRows label="Loading links" />
        ) : !links.data.length ? (
          <p className="muted">No link is active.</p>
        ) : (
          <ul className="import-list">
            {links.data.map((share) => (
              <li
                className={`card import-row${share.token === created ? " share-new" : ""}`}
                key={share.token}
              >
                {share.token === created && (
                  <p className="share-ready" role="status" tabIndex={-1} ref={ready}>
                    Link ready. It works until you revoke it, and keeps this version of the skills.
                  </p>
                )}
                <ul className="share-names mono" id={`share-${share.token}`}>
                  {share.skills.map(({ name, version }) => (
                    <li key={name}>
                      {name} <span className="muted">v{version}</span>
                    </li>
                  ))}
                </ul>
                <p className="meta">Created {relative(share.createdAt)}</p>
                <CopyBlock
                  text={`${window.location.origin}/s/${share.token}`}
                  inline={{ before: "" }}
                />
                <div className="import-buttons">
                  <a
                    className="button button-secondary"
                    href={`/s/${share.token}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-describedby={`share-${share.token}`}
                  >
                    Open
                  </a>
                  <Revoke
                    token={share.token}
                    onRevoked={() => {
                      links.setData((all) => all?.filter((x) => x.token !== share.token) ?? null);
                      heading.current?.focus();
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Revoke({ token, onRevoked }: { token: Share["token"]; onRevoked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <AlertDialog.Root onOpenChange={() => setError("")}>
      <AlertDialog.Trigger asChild>
        <Button variant="secondary" aria-describedby={`share-${token}`}>
          Revoke
        </Button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="overlay" />
        <AlertDialog.Content className="dialog">
          <AlertDialog.Title>Revoke this link?</AlertDialog.Title>
          <AlertDialog.Description>
            The page stops showing these skills at once. Copies already added stay with their owner.
          </AlertDialog.Description>
          <ErrorLine error={error} />
          <div className="dialog-actions">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary">Cancel</Button>
            </AlertDialog.Cancel>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await api.revokeShare(token);
                  onRevoked();
                } catch (e) {
                  // Already revoked elsewhere: the link is gone all the same.
                  if (e instanceof ApiError && e.status === 404) return onRevoked();
                  setError(problem(e));
                  setBusy(false);
                }
              }}
            >
              Revoke link
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

const LOOKS = {
  key: "a key",
  password: "a password",
  email: "an email address",
  phone: "a phone number",
};

function flags(content: string, file?: string) {
  const lines = content.split(/\r?\n/);
  return [...findSecrets(content), ...findContacts(content)]
    .sort((a, b) => a.line - b.line)
    .map(({ line, kind }) => ({ file, line, kind, text: lines[line - 1].trim() }));
}

function Flags({ found }: { found: ReturnType<typeof flags> }) {
  if (!found.length) return null;
  return (
    <div className="import-secret">
      <TriangleAlert size={17} aria-hidden="true" />
      <div>
        <ul>
          {found.slice(0, 5).map(({ file, line, kind, text }) => {
            const chars = [...text];
            return (
              <li key={`${file}-${line}-${kind}`}>
                {file ? `${file}, line` : "Line"} {line} looks like {LOOKS[kind]}:
                <code>
                  {visible(chars.slice(0, 120).join("")) + (chars.length > 120 ? "…" : "")}
                </code>
              </li>
            );
          })}
        </ul>
        {found.length > 5 && <p>and {found.length - 5} more</p>}
      </div>
    </div>
  );
}

/** The skills as they would be shared, each text file read once to find secrets and contacts. */
async function review(names: string[]) {
  const all = await Promise.all(
    names.map(async (name) => {
      if (!validName.test(name)) return { name, skill: null };
      try {
        return { name, skill: (await api.skill(name)).skill };
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return { name, skill: null };
        throw e;
      }
    }),
  );
  const skills = all.flatMap(({ skill }) => {
    if (!skill) return [];
    const bytes = new Map<string, Uint8Array>();
    return {
      ...skill,
      scripts: scriptsOf(skill.files),
      found: flags(skill.content),
      bytes,
      read: async (path: string) =>
        bytes.get(path) ?? (await api.skillFile(skill.name, path, skill.version)),
    };
  });
  await pool(
    skills.flatMap((skill) => skill.files.map((file) => ({ skill, ...file }))),
    async ({ skill, path, size }) => {
      if (size > MAX_SCAN) return;
      const data = await skill.read(path);
      skill.bytes.set(path, data);
      const text = textOf(data);
      if (text !== null) skill.found.push(...flags(text, path));
    },
  );
  return { skills, missing: all.filter((x) => !x.skill).map((x) => x.name) };
}

function Preview({ names, onCreated }: { names: string[]; onCreated: () => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const loaded = useLoad(() => review(names));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  const missing = loaded.data?.missing ?? [];
  const skills = loaded.data?.skills ?? [];
  const flagged = skills.some((s) => s.found.length > 0);
  const scripts = skills.reduce((n, s) => n + s.scripts.size, 0);

  async function create() {
    setBusy(true);
    setFailure("");
    try {
      const { share } = await api.createShare(
        skills.map(({ name, version }) => ({ name, version })),
      );
      onCreated();
      navigate("/share", { replace: true, state: { created: share.token } });
    } catch (e) {
      setFailure(problem(e));
      // Show the new texts before anything can be shared.
      if (e instanceof ApiError && e.code === "conflict") loaded.reload();
      setBusy(false);
    }
  }

  return (
    <>
      <Link className="back" to="/share">
        <ArrowLeft size={15} /> Back
      </Link>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Share skills</div>
          <h1 ref={heading} tabIndex={-1}>
            Check before you share
          </h1>
          <p>
            Anyone with the link can read and download the text and all files of{" "}
            {count(names.length, "skill")}, with name and description, as they are now.
          </p>
          <p className="muted">
            Not included: state, history, checks, tests, image, your name and your email.
          </p>
        </div>
      </div>
      {loaded.error ? (
        <LoadError error={loaded.error} retry={loaded.reload} />
      ) : !loaded.data ? (
        <SkeletonRows label="Loading texts and files" />
      ) : missing.length ? (
        <p className="error" role="alert">
          There is no skill named {missing.join(", ")}. Go back and choose again.
        </p>
      ) : (
        <ul className="import-list">
          {skills.map((skill) => (
            <li className="card import-row" key={skill.name}>
              <div className="title-line">
                <h2>{skill.name}</h2>
                <Badge>v{skill.version}</Badge>
              </div>
              <Flags found={skill.found} />
              {skill.scripts.size > 0 && (
                <Warning>
                  {count(skill.scripts.size, "script")}. The other person’s AI can run{" "}
                  {skill.scripts.size === 1 ? "it" : "them"} on their computer.
                </Warning>
              )}
              <SkillText text={skill.content} open={skills.length <= 3} />
              {skill.files.length > 0 && (
                <Fold
                  summary={count(skill.files.length, "file")}
                  initial={skill.scripts.size > 0 && scripts <= 3}
                >
                  <FileList
                    files={skill.files}
                    scripts={skill.scripts}
                    read={skill.read}
                    openScripts={scripts <= 3}
                  />
                </Fold>
              )}
            </li>
          ))}
        </ul>
      )}
      {!missing.length && !loaded.error && (
        <div className="import-bar">
          {failure && (
            <div className="import-failure">
              <ErrorLine error={failure} />
            </div>
          )}
          <div className="import-buttons">
            <Button disabled={busy || !loaded.data} onClick={() => void create()}>
              {busy ? "Creating…" : flagged ? "Create the link anyway" : "Create the link"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
