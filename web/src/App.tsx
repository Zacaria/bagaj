import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Copy, MoreHorizontal, Plus } from "lucide-react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import * as Switch from "@radix-ui/react-switch";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  api,
  ApiError,
  message,
  oauthDecisionBody,
  relative,
  type Connection,
  type Grant,
  type Settings,
  type Skill,
  type SkillState,
  type SkillSummary,
  type User,
  type Usage,
  type Version,
  type VersionSummary,
} from "@/lib/api";
import { Badge, Button, Card, Input, Textarea } from "@/components/ui/primitives";
import { DiffView } from "@/components/DiffView";
import { SkillAvatar, SkillImageHeading } from "@/components/SkillImage";
import { CopyBlock, InstallPicker, Landing } from "@/Landing";
import { homeRedirect, safeNext } from "@/lib/home";
import { setupPrompt } from "@/landing/install";
import { aiTool } from "../../worker/analytics";

type AuthState = {
  user: User | null;
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
};
const Auth = createContext<AuthState>({
  user: null,
  loading: true,
  error: "",
  refresh: async () => {},
});
function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const result = await api.me();
      setUser(result.user);
      setError("");
    } catch (e) {
      setUser(null);
      // This first call can leave before f.js watches fetch.
      if (e instanceof ApiError && e.status >= 500)
        window.friction?.("server", `GET /api/me ${e.status}`);
      setError(e instanceof ApiError && e.status === 401 ? "" : message(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return <Auth.Provider value={{ user, loading, error, refresh }}>{children}</Auth.Provider>;
}
function Page({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {children}
    </motion.div>
  );
}
function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error.split(/(https?:\/\/\S+)/).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  ) : null;
}
function AuthCard({
  onSuccess,
  callbackURL,
  defaultMode = "up",
}: {
  onSuccess: () => void;
  callbackURL: string;
  defaultMode?: "up" | "in";
}) {
  const [mode, setMode] = useState<"up" | "in">(defaultMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const oauthError = params.has("error") ? "Google sign-in failed. Please try again." : "";
  params.delete("error");
  const errorCallbackURL = location.pathname + (params.size ? `?${params}` : "");
  useEffect(() => {
    const failed = new URLSearchParams(window.location.search).get("error");
    // access_denied: the visitor cancelled on Google's page.
    if (failed !== null && failed !== "access_denied") window.friction?.("step", "connexion");
    api
      .authProviders()
      .then((providers) => setGoogle(providers.google))
      .catch(() => setGoogle(false));
  }, []);
  const { refresh } = useContext(Auth);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "up") await api.signUp(email, password, name);
      else await api.signIn(email, password);
      await refresh();
      onSuccess();
    } catch (err) {
      window.friction?.("step", "connexion");
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="auth-card">
      <div className="tab-row" role="tablist" aria-label="Account">
        <button
          role="tab"
          aria-selected={mode === "up"}
          onClick={() => {
            setMode("up");
            setError("");
          }}
        >
          Sign up
        </button>
        <button
          role="tab"
          aria-selected={mode === "in"}
          onClick={() => {
            setMode("in");
            setError("");
          }}
        >
          Sign in
        </button>
      </div>
      {google && (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await api.googleSignIn(callbackURL, errorCallbackURL);
              } catch (e) {
                window.friction?.("step", "connexion");
                setError(message(e));
                setBusy(false);
              }
            }}
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.19 3.32v2.77h3.56c2.08-1.92 3.27-4.75 3.27-8.1Z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.56-2.77c-.98.66-2.23 1.06-3.72 1.06-2.87 0-5.3-1.94-6.17-4.54H2.15v2.84A11 11 0 0 0 12 23Z"
              />
              <path
                fill="#FBBC05"
                d="M5.83 14.1A6.6 6.6 0 0 1 5.48 12c0-.73.13-1.44.35-2.1V7.06H2.15a11 11 0 0 0 0 9.88l3.68-2.84Z"
              />
              <path
                fill="#EA4335"
                d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.83 9.9C6.7 7.3 9.13 5.36 12 5.36Z"
              />
            </svg>
            Continue with Google
          </Button>
          <div className="auth-divider">
            <span>or</span>
          </div>
        </>
      )}
      <form onSubmit={submit} className="form-stack">
        {mode === "up" && (
          <label>
            Name
            <Input
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
        )}
        <label>
          Email
          <Input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <Input
            type="password"
            autoComplete={mode === "up" ? "new-password" : "current-password"}
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <ErrorLine error={error || oauthError} />
        <Button disabled={busy}>
          {busy ? "Please wait…" : mode === "up" ? "Create account" : "Sign in"}{" "}
          <ArrowRight size={16} />
        </Button>
      </form>
      {(mode === "up" || google) && (
        <p className="auth-legal">
          By creating an account you accept the <a href="/terms">Terms</a>. The{" "}
          <a href="/privacy">Privacy policy</a> explains how we handle your data.
        </p>
      )}
    </Card>
  );
}
function LegalFooter() {
  return (
    <footer className="legal-footer">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/support">Support</a>
      <a href="/legal-notice">Legal notice</a>
      <a href="https://github.com/Zacaria/bagaj">Source code</a>
    </footer>
  );
}
function Home() {
  const { user, loading, error } = useContext(Auth);
  const navigate = useNavigate();
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  const next = search.get("next");
  const destination = safeNext(next);
  if (loading) return <div className="loading">Loading…</div>;
  const redirect = homeRedirect(Boolean(user), location.search);
  if (redirect) return <Navigate to={redirect} replace />;
  return (
    <Landing
      signedIn={Boolean(user)}
      next={next !== null || search.has("error")}
      error={error}
      footer={<LegalFooter />}
      authCard={(mode) => (
        <AuthCard
          defaultMode={mode}
          callbackURL={destination}
          onSuccess={() => navigate(destination, { replace: true })}
        />
      )}
    />
  );
}
function Shell({ children }: { children: ReactNode }) {
  const { user, loading, error, refresh } = useContext(Auth);
  const location = useLocation();
  const [signoutError, setSignoutError] = useState("");
  if (loading) return <div className="loading">Loading…</div>;
  if (!user && !error)
    return (
      <Navigate
        to={`/?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
        replace
      />
    );
  if (!user)
    return (
      <main className="container">
        <ErrorLine error={error} />
        <Button onClick={() => void refresh()}>Try again</Button>
      </main>
    );
  return (
    <>
      <header className="topbar">
        <div className="top-inner">
          <Link className="wordmark" to="/">
            <img className="wordmark-mark" src="/brand/bagaj-mark-on-dark.svg" alt="" />
            Bagaj
          </Link>
          <nav aria-label="Main navigation">
            <NavLink to="/skills">Skills</NavLink>
            <NavLink to="/connect">Connect</NavLink>
            <NavLink to="/settings">Settings</NavLink>
            {user.admin && <NavLink to="/admin">Admin</NavLink>}
          </nav>
          <div className="account">
            <span>{user.email}</span>
            <button
              onClick={async () => {
                try {
                  await api.signOut();
                  await refresh();
                } catch (e) {
                  setSignoutError(message(e));
                }
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        <ErrorLine error={signoutError} />
        <Page>{children}</Page>
        <LegalFooter />
      </main>
    </>
  );
}
function Skills() {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null);
  const [error, setError] = useState("");
  const reduced = useReducedMotion();
  useEffect(() => {
    api
      .skills()
      .then((r) => setSkills(r.skills))
      .catch((e) => setError(message(e)));
  }, []);
  return (
    <>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Your collection</div>
          <h1>Skills</h1>
          <p className="muted">The instructions your AI takes with it.</p>
        </div>
        <Link to="/skills/new" className="button button-primary">
          <Plus size={16} /> New skill
        </Link>
      </div>
      <ErrorLine error={error} />
      {skills === null && !error && (
        <div className="skill-list" role="status" aria-busy="true" aria-label="Loading skills">
          {[0, 1, 2].map((n) => (
            <div className="skill-card card" key={n}>
              <span className="skill-avatar skeleton" />
              <div className="skill-card-text">
                <span className="skeleton skeleton-line short" />
                <span className="skeleton skeleton-line" />
              </div>
            </div>
          ))}
        </div>
      )}
      {skills?.length === 0 && (
        <Card className="empty">
          <div className="empty-mark">✳</div>
          <h2>No skills yet.</h2>
          <p>
            Connect Bagaj to your AI, then send it 3 texts you wrote and ask it to build your voice.
          </p>
          <Link className="button button-primary" to="/connect">
            Connect your AI <ArrowRight size={16} />
          </Link>
        </Card>
      )}
      <div className="skill-list">
        {skills?.map((skill, i) => (
          <motion.div
            key={skill.name}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, delay: reduced ? 0 : Math.min(i * 0.04, 0.2) }}
          >
            <Link className="skill-card card" to={`/skills/${encodeURIComponent(skill.name)}`}>
              <SkillAvatar name={skill.name} image={skill.image} />
              <div className="skill-card-text">
                <h2 className="mono">{skill.name}</h2>
                <p>{skill.description}</p>
                <div className="meta">
                  v{skill.version} <span>·</span> updated {relative(skill.updatedAt)}
                </div>
              </div>
              <ArrowRight className="skill-arrow" size={18} />
            </Link>
          </motion.div>
        ))}
      </div>
    </>
  );
}
const template = (name: string) =>
  `---\nname: ${name}\ndescription: What this skill does, and when to use it.\n---\n\n## Steps\n1. First step.\n2. Next step.\n\n## Rules\n- A rule to follow every time.\n\n## Expected result\nWhat the finished work looks like.\n`;
function NewSkill() {
  const [name, setName] = useState("");
  const [content, setContent] = useState(template(""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Link className="back" to="/skills">
        <ArrowLeft size={15} /> Skills
      </Link>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Your collection</div>
          <h1>New skill</h1>
          <p className="muted">Start with a name and a few instructions.</p>
        </div>
      </div>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await api.saveSkill(name, content);
            navigate(`/skills/${encodeURIComponent(name)}`);
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Skill name
          <Input
            value={name}
            placeholder="meeting-report"
            onChange={(e) => {
              const next = e.target.value;
              setContent((c) => c.replace(/^name: .*$/m, `name: ${next}`));
              setName(next);
            }}
            required
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            maxLength={64}
          />
          <span className="hint">Lowercase letters, numbers and single hyphens.</span>
        </label>
        <label>
          SKILL.md
          <Textarea
            className="editor"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
            spellCheck={false}
          />
        </label>
        <ErrorLine error={error} />
        <div>
          <Button disabled={busy}>Create skill</Button>
        </div>
      </form>
    </>
  );
}
function parseFront(content: string) {
  const match = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  if (!match) return { name: "", description: "", body: content };
  const name = match[1].match(/^name:\s*(.*)$/m)?.[1] || "";
  const description = match[1].match(/^description:\s*(.*)$/m)?.[1] || "";
  return {
    name: name.replace(/^['"]|['"]$/g, ""),
    description: description.replace(/^['"]|['"]$/g, ""),
    body: content.slice(match[0].length),
  };
}
function Preview({ content }: { content: string }) {
  const front = parseFront(content);
  return (
    <div className="preview">
      <div className="frontmatter">
        <strong className="mono">{front.name || "SKILL.md"}</strong>
        <p>{front.description}</p>
      </div>
      <div className="markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{front.body}</ReactMarkdown>
      </div>
    </div>
  );
}
function EditorSkeleton({ title = false }: { title?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Loading" role="status">
      {title && (
        <div className="skeleton-heading">
          <span className="skill-avatar skeleton" />
          <div className="skeleton skeleton-title" />
        </div>
      )}
      <div className="editor-box skeleton-editor">
        <div className="editor-toolbar">
          <span className="skeleton skeleton-line short" />
        </div>
        <div className="skeleton-lines">
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line short" />
        </div>
      </div>
    </div>
  );
}
function SkillStateTab({
  name,
  version,
  open,
  onAddSection,
}: {
  name: string;
  version: number;
  open: boolean;
  onAddSection: () => void;
}) {
  const [state, setState] = useState<SkillState | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "cleared" | "restored" | null>(null);
  const [conflict, setConflict] = useState<"draft" | "action" | null>(null);
  const [retry, setRetry] = useState(0);
  const snapshot = useRef({ state, draft });
  if (state) snapshot.current = { state, draft };
  // Read again each time the tab opens: the AI may have saved in between. An unsaved draft is kept.
  useEffect(() => {
    if (!open) return;
    let active = true;
    const before = snapshot.current;
    setState(null);
    setError("");
    api
      .state(name)
      .then(({ state: next }) => {
        if (!active) return;
        setState(next);
        if (before.state && before.draft !== before.state.content) {
          setDraft(before.draft);
          if (before.state.revision !== next.revision) setConflict("draft");
        } else setDraft(next.content);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [name, version, open, retry]);
  async function save(text: string, action: "saved" | "cleared" | "restored") {
    if (!state) return;
    setBusy(true);
    setError("");
    setNotice(null);
    setConflict(null);
    try {
      const result = await api.saveState(name, text, state.revision);
      setState(result.state);
      setDraft(result.state.content);
      setNotice(action);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        try {
          const { state: next } = await api.state(name);
          setState(next);
          if (action !== "saved") setDraft(next.content);
          setConflict(action === "saved" ? "draft" : "action");
        } catch (fetchError) {
          setError(message(fetchError));
        }
      } else setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!state)
    return error ? (
      <>
        <ErrorLine error={error} />
        <Button onClick={() => setRetry(retry + 1)}>Try again</Button>
      </>
    ) : (
      <EditorSkeleton />
    );
  const bytes = new TextEncoder().encode(draft).length;
  const changed = draft !== state.content;
  return (
    <div className="state-tab">
      <p className="muted state-intro">
        Where things stand for this skill. Your AI reads it before the task and updates it when you
        decide something. Saving it creates no new version.
      </p>
      {!state.enabled && !state.content && !state.previous && !changed && !conflict ? (
        <Card className="empty">
          <h2>This skill keeps no state.</h2>
          <p>
            Add a “State” section to the skill to say what your AI should keep from one conversation
            to the next.
          </p>
          <Button onClick={onAddSection}>Add the section</Button>
        </Card>
      ) : (
        <>
          {!state.enabled && (
            <p className="hint state-hint">
              The skill no longer has a “## State” section, so your AI does not read this text.
            </p>
          )}
          <div className="editor-box">
            <div className="editor-toolbar">
              <span className="mono">State</span>
              <span className="state-meta">
                <span>
                  {state.updatedAt !== null
                    ? `saved ${relative(state.updatedAt)}`
                    : "nothing recorded yet"}
                </span>
                <span className={bytes > 8192 ? "danger-text" : ""}>
                  {(bytes / 1024).toFixed(1)} / 8 KB
                </span>
              </span>
            </div>
            <Textarea
              disabled={busy}
              aria-label="State of the skill"
              className="editor state-editor"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setNotice(null);
              }}
              placeholder="Nothing recorded yet. Your AI fills this in as you decide things, or you can write it here."
            />
          </div>
          {conflict && (
            <>
              <p className="error" role="alert">
                {conflict === "draft"
                  ? "This state was changed elsewhere while you were editing. Your text is still in the editor; the newer one is below. Save again to replace it."
                  : "This state was changed elsewhere. Here is the newer text."}
              </p>
              {conflict === "draft" && <pre className="full-text">{state.content}</pre>}
            </>
          )}
          <ErrorLine error={error} />
          <div className="save-row state-actions">
            {changed ? (
              <>
                <Button disabled={busy || bytes > 8192} onClick={() => void save(draft, "saved")}>
                  Save state
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setDraft(state.content);
                    setConflict(null);
                    setNotice(null);
                  }}
                >
                  Discard changes
                </Button>
              </>
            ) : (
              <>
                {state.previous && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void save(state.previous, "restored")}
                  >
                    Restore previous text
                  </Button>
                )}
                {state.content && (
                  <Button variant="ghost" disabled={busy} onClick={() => void save("", "cleared")}>
                    Clear
                  </Button>
                )}
              </>
            )}
          </div>
          {notice && (
            <div className="saved state-status" role="status">
              <Check size={16} />{" "}
              {notice === "saved"
                ? "State saved"
                : notice === "cleared"
                  ? "State cleared"
                  : "Previous text restored"}
              {notice !== "saved" && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void save(state.previous, "restored")}
                >
                  Undo
                </Button>
              )}
            </div>
          )}
          {state.previous && (
            <details className="state-previous">
              <summary>Previous text</summary>
              <pre className="full-text">{state.previous}</pre>
            </details>
          )}
        </>
      )}
    </div>
  );
}
function SkillDetail() {
  const { name = "" } = useParams();
  const navigate = useNavigate();
  const [skill, setSkill] = useState<Skill | null>(null);
  const [image, setImage] = useState<number | null>(null);
  const [content, setContent] = useState("");
  const [note, setNote] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab = requestedTab === "state" || requestedTab === "history" ? requestedTab : "write";
  function setTab(next: "write" | "state" | "history") {
    const params = new URLSearchParams(searchParams);
    if (next === "write") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params);
  }
  const [focusEditor, setFocusEditor] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ diff: string; text: string } | null>(null);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [selected, setSelected] = useState<Version | null>(null);
  const [full, setFull] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setSkill(null);
    setError("");
    api
      .skill(name)
      .then((r) => {
        if (!active) return;
        setSkill(r.skill);
        setImage(r.skill.image);
        setContent(r.skill.content);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [name]);
  useEffect(() => {
    if (focusEditor && tab === "write" && !preview) {
      document.querySelector<HTMLTextAreaElement>('[aria-label="SKILL.md content"]')?.focus();
      setFocusEditor(false);
    }
  }, [focusEditor, tab, preview]);
  useEffect(() => {
    if (tab !== "history") return;
    setHistoryLoading(true);
    api
      .versions(name)
      .then((r) => {
        setVersions(r.versions);
        if (r.versions[0])
          return api.version(name, r.versions[0].version).then((v) => setSelected(v.version));
        setSelected(null);
      })
      .catch((e) => setError(message(e)))
      .finally(() => setHistoryLoading(false));
  }, [name, tab, skill?.version]);
  if (!skill)
    return (
      <>
        <Link className="back" to="/skills">
          <ArrowLeft size={15} /> Skills
        </Link>
        <ErrorLine error={error} />
        {!error && <EditorSkeleton title />}
      </>
    );
  async function save() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await api.saveSkill(name, content, note);
      setSkill(r.skill);
      setContent(r.skill.content);
      setNote("");
      setResult({ diff: r.diff, text: r.changed ? `Saved as v${r.version}` : "No change" });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Link className="back" to="/skills">
        <ArrowLeft size={15} /> Skills
      </Link>
      <div className="section-heading detail-heading">
        <SkillImageHeading key={name} name={name} image={image} onChange={setImage}>
          <div className="title-line">
            <h1 className="mono skill-title">{skill.name}</h1>
            <Badge>v{skill.version}</Badge>
          </div>
          <p className="muted">{skill.description}</p>
        </SkillImageHeading>
        <AlertDialog.Root>
          <Dropdown.Root>
            <Dropdown.Trigger asChild>
              <Button variant="ghost" aria-label="Skill actions">
                <MoreHorizontal size={21} />
              </Button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content className="menu" align="end">
                <AlertDialog.Trigger asChild>
                  <Dropdown.Item
                    className="menu-item danger-text"
                    onSelect={(e) => e.preventDefault()}
                  >
                    Delete skill
                  </Dropdown.Item>
                </AlertDialog.Trigger>
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="overlay" />
            <AlertDialog.Content className="dialog">
              <AlertDialog.Title>Delete {skill.name}?</AlertDialog.Title>
              <AlertDialog.Description>
                This permanently deletes the skill, all its versions, its state and its image.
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
                    try {
                      await api.deleteSkill(name);
                      navigate("/skills");
                    } catch (e) {
                      setError(message(e));
                      setBusy(false);
                    }
                  }}
                >
                  Delete skill
                </Button>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
      <div className="tab-row main-tabs" role="tablist" aria-label="Skill sections">
        {(["write", "state", "history"] as const).map((item, index, tabs) => (
          <button
            key={item}
            id={`skill-tab-${item}`}
            role="tab"
            aria-selected={tab === item}
            aria-controls={`skill-panel-${item}`}
            tabIndex={tab === item ? 0 : -1}
            onClick={() => setTab(item)}
            onKeyDown={(event) => {
              let next = index;
              if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
              else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              else return;
              event.preventDefault();
              setTab(tabs[next]);
              document.getElementById(`skill-tab-${tabs[next]}`)?.focus();
            }}
          >
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      <ErrorLine error={error} />
      <div
        role="tabpanel"
        id="skill-panel-state"
        aria-labelledby="skill-tab-state"
        hidden={tab !== "state"}
      >
        <SkillStateTab
          key={name}
          name={name}
          version={skill.version}
          open={tab === "state"}
          onAddSection={() => {
            setContent((current) =>
              /^##[ \t]+State[ \t]*#*[ \t]*\r?$/im.test(current)
                ? current
                : current.replace(/[\r\n]*$/, "") +
                  "\n## State\nKeep what is done, what is planned and what I decided.\n",
            );
            setPreview(false);
            setFocusEditor(true);
            setTab("write");
          }}
        />
      </div>
      {tab === "write" ? (
        <div role="tabpanel" id="skill-panel-write" aria-labelledby="skill-tab-write">
          <div className="editor-box">
            <div className="editor-toolbar">
              <span className="mono">SKILL.md</span>
              <div className="segmented">
                <button aria-pressed={!preview} onClick={() => setPreview(false)}>
                  Write
                </button>
                <button aria-pressed={preview} onClick={() => setPreview(true)}>
                  Preview
                </button>
              </div>
            </div>
            {preview ? (
              <Preview content={content} />
            ) : (
              <Textarea
                aria-label="SKILL.md content"
                className="editor"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                spellCheck={false}
              />
            )}
          </div>
          <div className="save-row">
            <Input
              aria-label="Describe your change"
              placeholder="Describe your change (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button disabled={busy || content === skill.content} onClick={() => void save()}>
              Save changes
            </Button>
          </div>
          {result && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
            >
              <p className="saved">
                <Check size={16} /> {result.text}
              </p>
              {result.diff && <DiffView diff={result.diff} />}
            </motion.div>
          )}
        </div>
      ) : tab === "history" ? (
        <div
          className="history-grid"
          role="tabpanel"
          id="skill-panel-history"
          aria-labelledby="skill-tab-history"
        >
          <div className="version-list">
            {historyLoading && (
              <div
                aria-busy="true"
                aria-label="Loading history"
                role="status"
                className="history-skeleton"
              >
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-line short" />
              </div>
            )}
            {!historyLoading &&
              versions.map((v) => (
                <button
                  className={`version-item ${selected?.version === v.version ? "selected" : ""}`}
                  key={v.version}
                  onClick={() => {
                    setError("");
                    setFull(false);
                    api
                      .version(name, v.version)
                      .then((r) => setSelected(r.version))
                      .catch((e) => setError(message(e)));
                  }}
                >
                  <div>
                    <strong>v{v.version}</strong>{" "}
                    <Badge>{v.source === "mcp" ? "from your AI" : "edited here"}</Badge>
                  </div>
                  {v.note && <p>{v.note}</p>}
                  <span className="meta">{relative(v.createdAt)}</span>
                </button>
              ))}
          </div>
          <div className="history-detail">
            {!historyLoading && selected && (
              <>
                <div className="history-toolbar">
                  <div>
                    <strong>Version {selected.version}</strong>
                    <p className="meta">{relative(selected.createdAt)}</p>
                  </div>
                  <Button variant="secondary" onClick={() => setFull(!full)}>
                    {full ? "Show diff" : "Full text"}
                  </Button>
                </div>
                {full ? (
                  <pre className="full-text">{selected.content}</pre>
                ) : (
                  <DiffView diff={selected.diff} />
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
function Connect() {
  const url = `${window.location.origin}/mcp`;
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Take your voice with you</div>
          <h1>Connect Bagaj to your AI</h1>
          <p className="muted">Add Bagaj once, then use your skills in your conversations.</p>
        </div>
      </div>
      <Card className="connect-card">
        <label>Connector URL</label>
        <div className="copy-row">
          <Input readOnly value={url} aria-label="Connector URL" />
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                setError("");
              } catch {
                setError("Could not copy. Select the URL and copy it manually.");
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <ErrorLine error={error} />
      </Card>
      <div className="connect-section setup-prompt">
        <div className="eyebrow">Fastest</div>
        <h2>Let your AI set it up</h2>
        <p className="muted">
          Paste this into Claude Code, Codex, Gemini CLI or Copilot CLI and it adds Bagaj itself. In
          Claude or ChatGPT, it walks you through each click.
        </p>
        <CopyBlock text={setupPrompt} />
      </div>
      <div className="connect-section">
        <div className="eyebrow">Step by step</div>
        <h2>Pick your tool</h2>
        <InstallPicker />
      </div>
    </>
  );
}
function AdminPage() {
  const { user } = useContext(Auth);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<string | null>(null);
  useEffect(() => {
    if (!user?.admin) return;
    api
      .grants()
      .then((result) => setGrants(result.grants))
      .catch((e) => setError(message(e)));
  }, [user?.admin]);
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), 6000);
    return () => window.clearTimeout(timer);
  }, [removed]);
  if (!user?.admin) return <Navigate to="/skills" replace />;
  const add = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      const { grant } = await api.addGrant(value);
      setGrants((current) =>
        [grant, ...(current ?? []).filter((item) => item.email !== grant.email)].sort(
          (a, b) => b.createdAt - a.createdAt,
        ),
      );
      setEmail("");
      setRemoved(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Admin</div>
          <h1>Unlimited plan</h1>
          <p className="muted">These verified addresses have no limit on skills or characters.</p>
        </div>
      </div>
      <Card className="connect-card admin-card">
        <form
          className="copy-row"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void add(email);
          }}
        >
          <Input
            type="email"
            aria-label="Email address"
            placeholder="Email address"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <Button type="submit" disabled={busy || grants === null}>
            Add
          </Button>
        </form>
        <ErrorLine error={error} />
        {removed && (
          <div className="connection" role="status">
            <span>{removed} removed</span>
            <Button variant="secondary" disabled={busy} onClick={() => void add(removed)}>
              Undo
            </Button>
          </div>
        )}
        {grants === null && !error && <p className="muted">Loading…</p>}
        {grants?.length === 0 && <p className="muted">No address yet.</p>}
        {grants?.map((grant) => (
          <div className="connection" key={grant.email}>
            <div>
              <strong>{grant.email}</strong>
              <p className="meta">Added {relative(grant.createdAt)}</p>
            </div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await api.removeGrant(grant.email);
                  setGrants(
                    (current) => current?.filter((item) => item.email !== grant.email) ?? null,
                  );
                  setRemoved(grant.email);
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Remove
            </Button>
          </div>
        ))}
      </Card>
    </>
  );
}
function SettingsPage() {
  const { user } = useContext(Auth);
  const receiptKey = `bagaj-withdrawal-${user?.id}`;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [withdrawal, setWithdrawal] = useState<{ refunded: number; withdrawnAt: number } | null>(
    () => {
      try {
        return JSON.parse(localStorage.getItem(receiptKey) || "null");
      } catch {
        return null;
      }
    },
  );
  const [usage, setUsage] = useState<Usage | null>(null);
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("plus") === "welcome" ? params.get("session_id") : null;
    (sessionId
      ? api.syncBilling(sessionId).then((value) => {
          setWelcome(true);
          params.delete("plus");
          params.delete("session_id");
          const query = params.toString();
          history.replaceState(
            null,
            "",
            window.location.pathname + (query ? `?${query}` : "") + window.location.hash,
          );
          return value;
        })
      : api.usage()
    )
      .then(setUsage)
      .catch((e) => setError(message(e)));
    api
      .settings()
      .then(setSettings)
      .catch((e) => setError(message(e)));
    api
      .connections()
      .then((r) => setConnections(r.connections))
      .catch((e) => setError(message(e)));
  }, []);
  useEffect(() => {
    if (usage && window.location.hash === "#plan")
      document.getElementById("plan")?.scrollIntoView();
  }, [usage]);
  const date = (value: number | null) =>
    value
      ? new Date(value).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "";
  async function billing(action: "checkout" | "cancel" | "resume" | "withdraw") {
    setBusy(true);
    setError("");
    try {
      if (action === "checkout") window.location.assign((await api.checkout()).url);
      else if (action === "withdraw") {
        const result = await api.withdrawPlus();
        setWithdrawal(result);
        try {
          localStorage.setItem(receiptKey, JSON.stringify(result));
        } catch {
          /* Receipt remains visible for this visit. */
        }
        setUsage(await api.usage());
      } else setUsage(await (action === "cancel" ? api.cancelPlus() : api.resumePlus()));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function update(change: Partial<Settings>) {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      setSettings(await api.saveSettings(change));
      setSaved(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <div className="eyebrow">Your preferences</div>
          <h1>Settings</h1>
          <p className="muted">Choose how Bagaj works for you.</p>
        </div>
        {saved && (
          <span className="saved">
            <Check size={16} /> Saved
          </span>
        )}
      </div>
      <ErrorLine error={error} />
      <section className="settings-section" id="plan">
        <h2>Your plan</h2>
        {welcome && <p>Welcome to Plus. Your new limits are active.</p>}
        {withdrawal && (
          <p>
            Withdrawal confirmed on {date(withdrawal.withdrawnAt)}. Refund of €
            {(withdrawal.refunded / 100).toFixed(2)} sent to your payment method.
          </p>
        )}
        {usage ? (
          <>
            <p>
              {usage.plan === "free"
                ? "Free plan"
                : usage.plan === "unlimited"
                  ? "Unlimited plan · no limit on skills or characters"
                  : usage.billing.cancelAtPeriodEnd
                    ? `Plus ends on ${date(usage.billing.currentPeriodEnd)}`
                    : `Plus plan · renews on ${date(usage.billing.currentPeriodEnd)}`}
            </p>
            <div className="plan-usage">
              {(["skills", "characters"] as const).map((key) => (
                <div key={key}>
                  <div className="plan-row">
                    <span>{key === "skills" ? "Skills" : "Characters"}</span>
                    <span>
                      {usage[key].toLocaleString("en-US")} /{" "}
                      {usage.limits[key]?.toLocaleString("en-US") ?? "Unlimited"}
                    </span>
                  </div>
                  {usage.limits[key] !== null && (
                    <div className="plan-bar">
                      <div
                        style={{
                          width: `${Math.min(100, (usage[key] / usage.limits[key]) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="muted">Loading plan…</p>
        )}
        {usage &&
          usage.plan !== "unlimited" &&
          (usage.plan === "free" ? (
            usage.billing.enabled ? (
              <>
                <p className="muted">100 skills and 1,000,000 characters. Cancel any time.</p>
                <Button disabled={busy} onClick={() => void billing("checkout")}>
                  Upgrade to Plus — €4/month
                </Button>
              </>
            ) : (
              <a className="plan-link" href="/#pricing">
                See plans
              </a>
            )
          ) : (
            <>
              {usage.billing.cancelAtPeriodEnd ? (
                <Button variant="secondary" disabled={busy} onClick={() => void billing("resume")}>
                  Keep Plus
                </Button>
              ) : (
                <AlertDialog.Root>
                  <AlertDialog.Trigger asChild>
                    <Button variant="secondary" disabled={busy}>
                      Cancel Plus
                    </Button>
                  </AlertDialog.Trigger>
                  <AlertDialog.Portal>
                    <AlertDialog.Overlay className="overlay" />
                    <AlertDialog.Content className="dialog">
                      <AlertDialog.Title>Cancel Plus</AlertDialog.Title>
                      <AlertDialog.Description>
                        Plus stays active until {date(usage.billing.currentPeriodEnd)}. Then your
                        account returns to the free plan. Nothing is deleted.
                      </AlertDialog.Description>
                      <div className="dialog-actions">
                        <AlertDialog.Action asChild>
                          <Button onClick={() => void billing("cancel")}>Cancel Plus</Button>
                        </AlertDialog.Action>
                        <AlertDialog.Cancel asChild>
                          <Button variant="secondary">Keep Plus</Button>
                        </AlertDialog.Cancel>
                      </div>
                    </AlertDialog.Content>
                  </AlertDialog.Portal>
                </AlertDialog.Root>
              )}
              {usage.billing.withdrawUntil && usage.billing.withdrawUntil > Date.now() && (
                <>
                  <p className="muted">Full refund until {date(usage.billing.withdrawUntil)}.</p>
                  <AlertDialog.Root>
                    <AlertDialog.Trigger asChild>
                      <button type="button" className="plan-link" disabled={busy}>
                        Withdraw from contract here
                      </button>
                    </AlertDialog.Trigger>
                    <AlertDialog.Portal>
                      <AlertDialog.Overlay className="overlay" />
                      <AlertDialog.Content className="dialog">
                        <AlertDialog.Title>Withdraw from Plus</AlertDialog.Title>
                        <AlertDialog.Description>
                          Your subscription ends now and we refund €4.00 to your payment method.
                          Your account returns to the free plan. Nothing is deleted.
                        </AlertDialog.Description>
                        <div className="dialog-actions">
                          <AlertDialog.Action asChild>
                            <Button onClick={() => void billing("withdraw")}>
                              Confirm withdrawal
                            </Button>
                          </AlertDialog.Action>
                          <AlertDialog.Cancel asChild>
                            <Button variant="secondary">Keep Plus</Button>
                          </AlertDialog.Cancel>
                        </div>
                      </AlertDialog.Content>
                    </AlertDialog.Portal>
                  </AlertDialog.Root>
                </>
              )}
            </>
          ))}
      </section>
      {settings && (
        <>
          <section className="settings-section">
            <h2>When your AI learns from feedback</h2>
            <fieldset disabled={busy} className="radio-stack">
              <label>
                <input
                  type="radio"
                  name="updateMode"
                  checked={settings.updateMode === "auto"}
                  onChange={() => void update({ updateMode: "auto" })}
                />{" "}
                Save and show me the change
              </label>
              <label>
                <input
                  type="radio"
                  name="updateMode"
                  checked={settings.updateMode === "confirm"}
                  onChange={() => void update({ updateMode: "confirm" })}
                />{" "}
                Ask me before saving
              </label>
            </fieldset>
          </section>
          <section className="settings-section">
            <h2>How often your AI offers a skill clean-up</h2>
            <p className="muted">
              It suggests outdated, duplicate or contradictory rules to fix. Nothing changes without
              your yes.
            </p>
            <fieldset disabled={busy} className="radio-stack">
              {(
                [
                  ["monthly", "Every month, or after 10 corrections"],
                  ["weekly", "Every week, or after 10 corrections"],
                  ["off", "Never"],
                ] as const
              ).map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="cleanupFrequency"
                    checked={settings.cleanupFrequency === value}
                    onChange={() => void update({ cleanupFrequency: value })}
                  />{" "}
                  {label}
                </label>
              ))}
            </fieldset>
          </section>
          <section className="settings-section switch-row">
            <div>
              <h2 id="excerpts-label">Allow short verbatim excerpts from my texts</h2>
              <p className="muted">
                Off: your AI describes your style without copying your sentences.
              </p>
            </div>
            <Switch.Root
              className="switch"
              aria-labelledby="excerpts-label"
              checked={!!settings.excerpts}
              disabled={busy}
              onCheckedChange={(value) => void update({ excerpts: value })}
            >
              <Switch.Thumb className="switch-thumb" />
            </Switch.Root>
          </section>
        </>
      )}
      <section className="settings-section">
        <h2>Connected apps</h2>
        {connections?.length === 0 && <p className="muted">No connected apps yet.</p>}
        {connections?.map((c) => (
          <div className="connection" key={c.clientId}>
            <div>
              <strong>{c.clientName}</strong>
              <p className="meta">Connected {relative(c.connectedAt)}</p>
            </div>
            <Button
              variant="secondary"
              onClick={async () => {
                setError("");
                try {
                  await api.disconnect(c.clientId);
                  setConnections(
                    (current) => current?.filter((x) => x.clientId !== c.clientId) ?? null,
                  );
                } catch (e) {
                  setError(message(e));
                }
              }}
            >
              Disconnect
            </Button>
          </div>
        ))}
      </section>
      <p className="privacy">
        Skills are stored encrypted at rest and sent only to the AI you connect. We never train on
        your data.
      </p>
    </>
  );
}
function Authorize() {
  const { user, loading, error: authError, refresh } = useContext(Auth);
  const location = useLocation();
  const consentParams = new URLSearchParams(location.search);
  consentParams.delete("error");
  const consentCallback = location.pathname + (consentParams.size ? `?${consentParams}` : "");
  const [request, setRequest] = useState<{
    clientName: string;
    redirectUri: string;
    search: string;
    userId: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setRequest(null);
    if (!user) return;
    let active = true;
    const search = location.search;
    setError("");
    api
      .oauthRequest(search)
      .then((result) => {
        if (active) setRequest({ ...result, search, userId: user.id });
      })
      .catch((e) => {
        if (!active) return;
        window.friction?.("step", "connecteur");
        setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [user, location.search]);
  async function decide(decision: "approve" | "deny") {
    if (!request || request.search !== location.search || request.userId !== user?.id) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.oauthDecision(
        decision,
        oauthDecisionBody(request.search, request.userId),
      );
      window.location.href = r.redirect;
    } catch (e) {
      const tool = aiTool(request.clientName);
      window.friction?.("step", tool === "other" ? "connecteur" : `connecteur-${tool}`);
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <Page>
      <div className="consent-page">
        <Link className="wordmark" to="/">
          <img className="wordmark-mark" src="/brand/bagaj-mark-on-dark.svg" alt="" />
          Bagaj
        </Link>
        {loading ? (
          <p>Loading…</p>
        ) : !user ? (
          <>
            <div className="consent-intro">
              <div className="eyebrow">Connect your AI</div>
              <h1>Sign in to continue.</h1>
              <p className="muted">Use your Bagaj account to connect.</p>
            </div>
            <ErrorLine error={authError} />
            <AuthCard callbackURL={consentCallback} onSuccess={() => void refresh()} />
          </>
        ) : (
          <Card className="consent-card">
            <div className="eyebrow">Connection request</div>
            <ErrorLine error={error} />
            {request && request.search === location.search && request.userId === user.id && (
              <>
                <h1>{request.clientName} wants to read and update your Bagaj skills.</h1>
                <p className="muted">Signed in as {user.email}</p>
                <p className="hint">Return to {request.redirectUri}</p>
                <div className="consent-actions">
                  <Button variant="secondary" disabled={busy} onClick={() => void decide("deny")}>
                    Cancel
                  </Button>
                  <Button disabled={busy} onClick={() => void decide("approve")}>
                    Approve
                  </Button>
                </div>
              </>
            )}
            {(!request || request.search !== location.search || request.userId !== user.id) &&
              !error && <p>Loading request…</p>}
          </Card>
        )}
      </div>
    </Page>
  );
}
function NotFound() {
  const navigate = useNavigate();
  useEffect(() => {
    // f.js reads the address when it reports, so report before leaving; give it one second to load.
    const leave = () => {
      window.friction?.("404");
      navigate("/", { replace: true });
    };
    const timer = setTimeout(leave, window.friction ? 0 : 1000);
    return () => clearTimeout(timer);
  }, [navigate]);
  return <div className="loading">Loading…</div>;
}
export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/authorize" element={<Authorize />} />
        <Route
          path="/skills"
          element={
            <Shell>
              <Skills />
            </Shell>
          }
        />
        <Route
          path="/skills/new"
          element={
            <Shell>
              <NewSkill />
            </Shell>
          }
        />
        <Route
          path="/skills/:name"
          element={
            <Shell>
              <SkillDetail />
            </Shell>
          }
        />
        <Route
          path="/connect"
          element={
            <Shell>
              <Connect />
            </Shell>
          }
        />
        <Route
          path="/settings"
          element={
            <Shell>
              <SettingsPage />
            </Shell>
          }
        />
        <Route
          path="/admin"
          element={
            <Shell>
              <AdminPage />
            </Shell>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AuthProvider>
  );
}
