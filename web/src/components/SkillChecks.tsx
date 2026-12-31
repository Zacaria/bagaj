import { CopyBlock } from "@/Landing";
import { Button, Card } from "@/components/ui/primitives";
import { ErrorLine } from "@/components/ErrorLine";
import { useState } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import {
  api,
  message,
  relative,
  type SkillCheck,
  type SkillChecks,
  type SkillTest,
} from "@/lib/api";

const labels = {
  helps: "Helps",
  no_difference: "No difference",
  worse: "Worse",
  not_checked: "Not checked",
};
const tools = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  codex: "Codex",
  copilot: "GitHub Copilot",
  gemini: "Gemini",
  other: "Another AI",
};

type Props = { data: SkillChecks | null; error: string };
export function ChecksBadge({ data, error, onClick }: Props & { onClick: () => void }) {
  if (error) return null;
  if (!data)
    return (
      <span className="skeleton checks-badge-skeleton" role="status" aria-label="Loading checks" />
    );
  const { status, checks } = data.current;
  const failed = data.tests.filter(
    (test) => test.results.find((r) => r.version === data.current.version)?.passed === false,
  ).length;
  return (
    <button type="button" className="badge checks-badge" onClick={onClick}>
      {labels[status]}
      {status !== "not_checked" && ` · ${checks} ${checks === 1 ? "check" : "checks"}`}
      {failed > 0 && (
        <span className="danger-text">{` · ${failed} ${failed === 1 ? "test" : "tests"} failed`}</span>
      )}
    </button>
  );
}
function Results({ checks }: { checks: SkillCheck[] }) {
  return (
    <div className="checks-results">
      {checks.map((check, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Display-only checks can share values and contain no local state.
        <div className="checks-result" key={i}>
          <strong>{labels[check.result]}</strong>
          <span>v{check.version}</span>
          <span>{tools[check.tool]}</span>
          <time
            title={new Date(check.checkedAt).toLocaleString()}
            dateTime={new Date(check.checkedAt).toISOString()}
          >
            {relative(check.checkedAt)}
          </time>
        </div>
      ))}
    </div>
  );
}
function TestRow({
  test,
  version,
  name,
  onDeleted,
}: {
  test: SkillTest;
  version: number;
  name: string;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const result = test.results.find((r) => r.version === version);
  const status = result ? (result.passed ? "Passed" : "Failed") : "Not replayed";
  return (
    <details className="checks-test" open={status === "Failed" || undefined}>
      <summary>
        <strong>{status}</strong> · {test.situation}
      </summary>
      <div className="checks-test-body">
        <strong>Expected</strong>
        <p>{test.expected}</p>
        {test.results.map((r) => (
          <div className="checks-result" key={r.version}>
            v{r.version} {r.passed ? "Passed" : "Failed"} · {tools[r.tool]} ·{" "}
            {relative(r.checkedAt)}
          </div>
        ))}
        <AlertDialog.Root
          open={open}
          onOpenChange={(next) => {
            if (!busy) {
              setOpen(next);
              setError("");
            }
          }}
        >
          <AlertDialog.Trigger asChild>
            <Button variant="ghost">Delete test</Button>
          </AlertDialog.Trigger>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="overlay" />
            <AlertDialog.Content className="dialog">
              <AlertDialog.Title>Delete this test?</AlertDialog.Title>
              <AlertDialog.Description>
                This deletes the test and its results for every version. The skill does not change.
              </AlertDialog.Description>
              <ErrorLine error={error} />
              <div className="dialog-actions">
                <AlertDialog.Cancel asChild>
                  <Button variant="secondary" disabled={busy}>
                    Cancel
                  </Button>
                </AlertDialog.Cancel>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      await api.deleteTest(name, test.number);
                      setOpen(false);
                      onDeleted();
                    } catch (e) {
                      setError(message(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? "Deleting…" : "Delete test"}
                </Button>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
    </details>
  );
}
export function SkillChecksTab({
  name,
  data,
  error,
  retry,
}: Props & { name: string; retry: () => void }) {
  if (error)
    return (
      <>
        <ErrorLine error={error} />
        <Button onClick={retry}>Try again</Button>
      </>
    );
  if (!data)
    return (
      <div role="status" aria-label="Loading checks" aria-busy="true">
        <Card className="checks-card checks-loading">
          <span className="skeleton skeleton-line short" />
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line" />
        </Card>
        <div className="history-skeleton">
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line" />
        </div>
      </div>
    );
  const { current, checks, tests } = data;
  const rankedTests = tests
    .map((test) => ({
      test,
      rank:
        test.results.find((r) => r.version === current.version)?.passed === false
          ? 0
          : test.results.some((r) => r.version === current.version)
            ? 2
            : 1,
    }))
    .sort((a, b) => a.rank - b.rank || a.test.number - b.test.number);
  const counts = [2, 0, 1].map((rank) => rankedTests.filter((item) => item.rank === rank).length);
  const currentResults = checks.filter((check) => check.version === current.version);
  const older = checks.filter((check) => check.version !== current.version);
  return (
    <div className="checks-tab">
      <Card className="checks-card">
        <h2>{labels[current.status]}</h2>
        <p className="mono checks-meta">
          v{current.version} · {current.checks} {current.checks === 1 ? "check" : "checks"}
        </p>
        {current.checks > 0 ? (
          <>
            <div className="checks-tally">
              <div>
                <strong>{current.helps}</strong> preferred with the skill
              </div>
              <div>
                <strong>{current.noDifference}</strong> no difference
              </div>
              <div>
                <strong>{current.worse}</strong> preferred without it
              </div>
            </div>
            {current.checks < 5 && (
              <p className="muted checks-note">
                {current.checks === 1
                  ? "One check is a hint, not a certainty. Check it on other real tasks."
                  : "A few checks are still a small sample. Check it on other real tasks."}
              </p>
            )}
          </>
        ) : (
          <p className="muted checks-note">
            No check on v{current.version} yet.{older.length > 0 && " Earlier results are below."}
          </p>
        )}
      </Card>
      <section className="checks-section">
        <h2>Tests</h2>
        {tests.length === 0 ? (
          <p className="muted">
            No test yet. When you correct your AI for good, it saves the case here, so that the
            mistake does not come back.
          </p>
        ) : (
          <>
            <p className="mono checks-meta">
              v{current.version}
              {counts.map((count, i) =>
                count > 0 ? ` · ${count} ${["passed", "failed", "not replayed"][i]}` : "",
              )}
            </p>
            <p className="muted checks-test-intro">
              Each test is a mistake you corrected. Your AI replays them when the skill changes.
            </p>
            {rankedTests.map(({ test }) => (
              <TestRow
                key={test.number}
                test={test}
                version={current.version}
                name={name}
                onDeleted={retry}
              />
            ))}
            <p className="muted checks-test-intro">To replay them now, send this to your AI.</p>
            <CopyBlock
              text={`Replay the tests of my Bagaj skill \`${name}\` and tell me which ones fail.`}
            />
          </>
        )}
      </section>
      <section className="checks-section">
        <h2>Check this skill</h2>
        <p className="muted state-intro">
          Your AI does one of your real tasks without this skill, then with it. You choose the
          better result without knowing which is which. Bagaj keeps your choice, never the two
          results.
        </p>
        <p className="muted">
          Open a new conversation with your AI, send this, then give it a real task.
        </p>
        <CopyBlock
          text={`Check my Bagaj skill \`${name}\` with me. Ask me for a real task, do it without the skill, then with it, and let me choose.`}
        />
        <p className="hint">
          The conversation must be new: once your AI has read the skill, it cannot do the task
          without it. If your app shows what your AI sends to Bagaj, do not open it before you
          choose.
        </p>
      </section>
      {checks.length > 0 && (
        <section className="checks-section">
          <h2>Results</h2>
          {currentResults.length > 0 && (
            <>
              {older.length > 0 && <h3>This version</h3>}
              <Results checks={currentResults} />
            </>
          )}
          {older.length > 0 && (
            <>
              {currentResults.length > 0 && <h3>Earlier versions</h3>}
              <Results checks={older} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
