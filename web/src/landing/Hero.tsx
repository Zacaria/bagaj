import { useEffect, useRef } from "react";
import { checked, choice, resultA, resultB } from "./check";
import "./hero.css";

// Blank lines are dropped so the first lines fit a card; the words stay verbatim.
const results = [
  { name: "A", text: resultA },
  { name: "B", text: resultB.replace(/\n+/g, "\n") },
];
const verdict = `${checked.status} · ${checked.checks} check`;

export function Hero({ action, onAction }: { action: string; onAction: () => void }) {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let idle = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      import("./hero-gl")
        .then(({ startHero }) => {
          if (!cancelled && scene.current) dispose = startHero(scene.current);
        })
        .catch(() => {
          /* The static scene remains visible. */
        });
    };
    const frame = requestAnimationFrame(() => {
      if ("requestIdleCallback" in window)
        idle = window.requestIdleCallback(load, { timeout: 1000 });
      else timer = setTimeout(load, 100);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (idle) window.cancelIdleCallback(idle);
      clearTimeout(timer);
      dispose?.();
    };
  }, []);
  return (
    <section id="hero" className="hero">
      <div className="hero__inner">
        <div className="hero__copy">
          <div className="hero__eyebrow">
            <span /> MCP · https://bagaj.io/mcp
          </div>
          <h1>
            Skills that work, <em>with the proof.</em>
          </h1>
          <p className="hero__sub">
            A skill tells your AI how you want a task done. Bagaj has your AI do the task without
            it, then with it, and you pick the better result.
          </p>
          <div className="hero__actions">
            <button type="button" onClick={onAction}>
              {action} <span aria-hidden="true">↗</span>
            </button>
            <a href="#install">Install in your AI ↓</a>
          </div>
          <p className="hero__compat">Works with Claude, ChatGPT, Codex and Gemini.</p>
        </div>
        <div className="hero__scene" ref={scene}>
          <div className="hero__fallback" aria-hidden="true" />
          {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: This decorative canvas has no focusable fallback content. */}
          <canvas className="hero__canvas" aria-hidden="true" />
          <p className="hero__sr">
            one customer message. Result A: {resultA} Result B: {resultB} You picked {choice}.{" "}
            {choice} used the skill. {checked.skill} v{checked.version} {verdict}
          </p>
          <div className="hero__source" data-source aria-hidden="true">
            <span className="hero__source-dot" />
            <span className="hero__source-label">one customer message</span>
          </div>
          <div className="hero__cards" aria-hidden="true">
            {results.map(({ name, text }) => (
              <div
                className="hero__card"
                data-card
                data-picked={name === choice || undefined}
                key={name}
              >
                <div className="hero__card-head">
                  <span>Result {name}</span>
                  {name === choice && (
                    <span className="hero__picked" data-step="picked">
                      You picked {choice}
                    </span>
                  )}
                </div>
                <p className="hero__result" data-result={text}>
                  <span>{text}</span>
                  <span className="hero__rest" />
                </p>
              </div>
            ))}
            <div className="hero__verdict" data-step="used">
              <div>{choice} used the skill</div>
              <div className="hero__skill" data-step="verdict">
                <strong>{checked.skill}</strong>
                <span>v{checked.version}</span>
                <span>{verdict}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
