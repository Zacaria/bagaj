/// <reference types="vite/client" />

interface Window {
  /** Set by f.js (index.html). Pass fixed words only: never an email, a token, a name or skill text. */
  friction?: (kind: "step" | "server" | "404", detail?: string) => void;
}
