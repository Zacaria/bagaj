import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { motion, useInView } from "motion/react";
import { diffLines } from "diff";
import {
  checked,
  checkPrompt,
  checkQuestion,
  checkTask,
  checkVerdict,
  choice,
  resultA,
  resultB,
} from "./check";
import {
  buildPrompt,
  sourceTexts,
  buildCalls,
  correctionPrompt,
  correctCalls,
  skillV1,
  skillV2,
  versions,
} from "./run";

function Scene({
  children,
  title,
  description,
  number,
  amount = 0.1,
}: {
  children: ReactNode;
  title: string;
  description: ReactNode;
  number: string;
  amount?: number;
}) {
  const visual = useRef<HTMLDivElement>(null);
  const visible = useInView(visual, { once: true, amount });
  const [replay, setReplay] = useState(0);
  return (
    <article className="how-scene">
      <div className="scene-copy">
        <div className="scene-index">{number} / 03</div>
        <h3>{title}</h3>
        <p>{description}</p>
        <button type="button" className="replay" onClick={() => setReplay((v) => v + 1)}>
          ↻ replay
        </button>
      </div>
      <motion.div
        ref={visual}
        key={replay}
        className={`scene-visual${visible ? " is-visible" : ""}`}
        initial={{ y: 20 }}
        animate={{ y: visible ? 0 : 20 }}
        transition={{ duration: 0.65 }}
      >
        {children}
      </motion.div>
    </article>
  );
}
function Calls({ calls }: { calls: typeof buildCalls }) {
  return (
    <div className="calls">
      <div className="visual-label">tool call</div>
      {calls.map((call, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Demo calls are stateless and may repeat.
        <div key={i}>
          → {call.tool}(
          {Object.entries(call.args)
            .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
            .join(", ")}
          )
        </div>
      ))}
    </div>
  );
}
function Skill({ version }: { version: 1 | 2 }) {
  const parts = diffLines(skillV1, skillV2);
  return (
    // biome-ignore lint/a11y/useSemanticElements: The pre preserves whitespace while naming the region.
    <pre role="region" className="skill-text" aria-label={`SKILL.md v${version}`}>
      {parts.map((part, i) => {
        if ((version === 1 && part.added) || (version === 2 && part.removed)) return null;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: Diff fragments may repeat and contain no state.
          <span key={i} className={part.added ? "added" : part.removed ? "removed" : ""}>
            {part.value}
          </span>
        );
      })}
    </pre>
  );
}
// Seconds before a step of the check appears.
const at = (seconds: number) => ({ "--d": `${seconds}s` }) as CSSProperties;
function code(text: string) {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: Text fragments can repeat and have no state.
      <code key={i}>{part}</code>
    ) : (
      part
    ),
  );
}
function Check() {
  return (
    <div className="visual-shell check-visual">
      <div className="chat-bubble">{checkPrompt}</div>
      <div className="chat-bubble">{checkTask}</div>
      <div className="check-results">
        {[
          { name: "A", text: resultA },
          { name: "B", text: resultB },
        ].map(({ name, text }, i) => (
          <div className="skill-panel reveal" style={at(0.6 + i * 0.8)} key={name}>
            <div className="panel-heading">
              <span>Result {name}</span>
              {name === choice && (
                <span className="used reveal" style={at(5.4)}>
                  {choice} used the skill
                </span>
              )}
            </div>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <div className="chat-bubble ai reveal" style={at(2.6)}>
        {checkQuestion}
      </div>
      <div className="chat-bubble answer reveal" style={at(3.6)}>
        {choice}
      </div>
      <div className="chat-bubble ai reveal" style={at(4.6)}>
        {checkVerdict.split("**").map((part, i) =>
          i % 2 ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: Text fragments can repeat and have no state.
            <strong key={i}>{code(part)}</strong>
          ) : (
            code(part)
          ),
        )}
        <div className="badge-row">
          <span className="state helps">
            {checked.skill} · v{checked.version} · {checked.status} · {checked.checks}&nbsp;check
          </span>
        </div>
      </div>
    </div>
  );
}
export function How() {
  const [version, setVersion] = useState<1 | 2>(2);
  return (
    <section id="how" className="lp-section how-section">
      <div className="lp-kicker">01 — HOW IT WORKS</div>
      <h2>
        How it <em>works</em>
      </h2>
      <Scene
        number="01"
        title="Show your AI how you do it"
        description="Explain a task once, or send a few examples. Your AI writes the skill and saves it in Bagaj."
      >
        <div className="visual-shell">
          <div className="chat-bubble">{buildPrompt}</div>
          <div className="source-cards">
            {sourceTexts.map((item) => (
              <div className="source-card" key={item.label}>
                <div className="visual-label">{item.label}</div>
                <p>{item.text}</p>
              </div>
            ))}
          </div>
          <div className="flow-arrow">↓</div>
          <div className="build-grid">
            <div className="skill-panel">
              <div className="panel-heading">
                <span>SKILL.md</span>
                <span>v1</span>
              </div>
              <Skill version={1} />
            </div>
            <div>
              <Calls calls={buildCalls} />
              <div className="skill-link">
                v1
                <br />
                bagaj.io/skills/my-voice
              </div>
            </div>
          </div>
        </div>
      </Scene>
      <Scene
        number="02"
        title="Check that it helps"
        description="Your AI does a real task without the skill, then with it. You choose between A and B before you know which is which."
        amount={0.2}
      >
        <Check />
      </Scene>
      <Scene
        number="03"
        title="Correct it once, it stays in the skill"
        description="When you correct a result, your AI updates the skill and shows you the diff. Every version is kept, so you can go back. The correction can also become a test that your AI replays on the next version."
      >
        <div className="visual-shell">
          <div className="chat-bubble correction">
            {correctionPrompt.split(/(!|Best regards)/g).map((part, i) =>
              part === "!" || part === "Best regards" ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: Repeated marks are stateless text fragments.
                <mark key={i}>{part}</mark>
              ) : (
                part
              ),
            )}
          </div>
          <Calls calls={correctCalls} />
          <div className="diff-panel">
            <div className="panel-heading">
              <span>SKILL.md</span>
              <span>v1 → v2</span>
            </div>
            {diffLines(skillV1, skillV2)
              .filter((part) => part.added || part.removed)
              .map((part, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Diff fragments may repeat and contain no state.
                <pre key={i} className={part.added ? "diff-added" : "diff-removed"}>
                  {part.value}
                </pre>
              ))}
          </div>
          <div className="history-panel">
            <div className="visual-label">VERSION HISTORY</div>
            <div className="timeline">
              {[...versions].reverse().map((v) => (
                <div key={v.version}>
                  <strong>● v{v.version}</strong>
                  <time>
                    {new Date(v.createdAt)
                      .toLocaleString("en-GB", {
                        timeZone: "UTC",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: false,
                      })
                      .replace(",", " ·")}{" "}
                    UTC
                  </time>
                  <span>{v.source}</span>
                  {v.note && <p>{v.note}</p>}
                </div>
              ))}
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: ARIA group preserves the existing tab layout without fieldset styling. */}
            <div className="version-tabs" role="group" aria-label="Skill versions">
              {([1, 2] as const).map((v) => (
                <button
                  type="button"
                  key={v}
                  aria-pressed={version === v}
                  onClick={() => setVersion(v)}
                >
                  v{v}
                </button>
              ))}
            </div>
            <Skill version={version} />
          </div>
        </div>
      </Scene>
    </section>
  );
}
