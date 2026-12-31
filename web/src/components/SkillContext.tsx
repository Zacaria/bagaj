import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui/primitives";
import { ErrorLine } from "@/components/ErrorLine";
import { api, message } from "@/lib/api";

const AIS = ["Claude", "ChatGPT", "Codex", "Gemini", "Copilot", "Other"];

type Context = { projects: string[]; ais: string[] };

function summary({ projects, ais }: Context) {
  // Past three names, count the rest so the line does not push the tabs down.
  const names =
    projects.length > 3
      ? `${projects.slice(0, 3).join(", ")} and ${projects.length - 3} more`
      : projects.join(", ");
  const limits = [
    names && `in ${names}`,
    ais.length && `with ${ais.map((ai) => (ai === "Other" ? "other AIs" : ai)).join(", ")}`,
  ].filter(Boolean);
  return limits.length ? `Offered only ${limits.join(", ")}` : "Offered everywhere";
}

export function SkillContext({ name }: { name: string }) {
  const [context, setContext] = useState<Context | null>(null);
  // The editor is open while there is a draft.
  const [draft, setDraft] = useState<{ projects: string; ais: string[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);
  const root = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry intentionally reloads context.
  useEffect(() => {
    let active = true;
    setError("");
    api
      .context(name)
      .then((result) => {
        if (active) setContext(result.context);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [name, retry]);

  function close() {
    setDraft(null);
    setError("");
    root.current?.querySelector<HTMLButtonElement>("[aria-expanded]")?.focus();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.saveContext(name, {
        projects: draft.projects
          .split(",")
          .map((project) => project.trim())
          .filter(Boolean),
        ais: draft.ais,
      });
      setContext(result.context);
      setSaved(true);
      close();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="skill-context" aria-label="Where this skill is offered" ref={root}>
      {!context ? (
        error ? (
          <>
            <ErrorLine error={error} />
            <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
              Try again
            </Button>
          </>
        ) : (
          <div
            className="skeleton skill-context-skeleton"
            role="status"
            aria-label="Loading where this skill is offered"
          />
        )
      ) : (
        <>
          <div className="skill-context-line">
            <p>{summary(context)}</p>
            <Button
              variant="secondary"
              aria-label="Change where this skill is offered"
              aria-expanded={!!draft}
              onClick={() => {
                if (busy) return;
                if (draft) return close();
                setSaved(false);
                setDraft({ projects: context.projects.join(", "), ais: context.ais });
              }}
            >
              Change
            </Button>
            <span role="status" className="saved">
              {saved && "Saved"}
            </span>
          </div>
          {draft && (
            // aria-disabled, not disabled: a disabled button would drop keyboard focus.
            <form className="card form-stack" onSubmit={save}>
              <div>
                <label htmlFor="context-projects">Projects</label>
                <Input
                  id="context-projects"
                  aria-describedby="context-projects-hint context-projects-note"
                  readOnly={busy}
                  value={draft.projects}
                  onChange={(e) => setDraft({ ...draft, projects: e.target.value })}
                />
                <span className="hint" id="context-projects-hint">
                  Separate names with commas. Leave empty for every project.
                </span>
                <p className="context-note" id="context-projects-note">
                  Bagaj cannot see which project you are in: your AI tells it. Use the name of the
                  repository or folder, or say the project's name in your request.
                </p>
              </div>
              <fieldset className="context-ais" aria-describedby="context-ais-hint">
                <legend>AIs</legend>
                <div className="context-chips">
                  {AIS.map((ai) => (
                    <label key={ai}>
                      <input
                        type="checkbox"
                        checked={draft.ais.includes(ai)}
                        onChange={(e) => {
                          if (busy) return;
                          setDraft({
                            ...draft,
                            ais: AIS.filter((other) =>
                              other === ai ? e.target.checked : draft.ais.includes(other),
                            ),
                          });
                        }}
                      />
                      {ai === "Other" ? "Other AIs" : ai}
                    </label>
                  ))}
                </div>
                <span className="hint" id="context-ais-hint">
                  Select none for every AI.
                </span>
              </fieldset>
              <details>
                <summary>How it works</summary>
                <p>
                  When your AI does not say which project it is in, a skill kept for a project is
                  not offered.
                </p>
                <p>Bagaj recognises an AI by the name its app gave when you connected it.</p>
                <p>
                  You can still ask for the skill by name anywhere. This keeps your lists short; it
                  does not protect the skill.
                </p>
              </details>
              <ErrorLine error={error} />
              <div className="context-actions">
                <Button type="submit" aria-disabled={busy}>
                  {busy ? "Saving…" : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) close();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
