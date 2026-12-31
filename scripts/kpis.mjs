#!/usr/bin/env node
// Weekly Bagaj KPIs: last 7 days vs the 7 before, from Web Analytics, Analytics Engine and D1.
// Needs a read-only Cloudflare token (Account Analytics Read + D1 Read) in CLOUDFLARE_API_TOKEN
// or in the file named by BAGAJ_KPIS_TOKEN_FILE (default ~/.config/bagaj/kpis-token).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const ACCOUNT = "a9810618a62922b9e27799339c9ee2c4";
const D1 = "7f442449-6dfc-4486-81fb-f72a0252871d";
const SITE_TAG = "dbeb38dc78104a028165994975f4ddb1"; // Web Analytics site bagaj.io
const DATASET = "bagaj_events";
const DAY = 86400000;

const token =
  process.env.CLOUDFLARE_API_TOKEN ||
  readFileSync(
    process.env.BAGAJ_KPIS_TOKEN_FILE || `${homedir()}/.config/bagaj/kpis-token`,
    "utf8",
  ).trim();
const api = async (path, init = {}) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...init.headers },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
};

const now = new Date(Math.floor(Date.now() / 60000) * 60000);
const periods = [
  { start: new Date(now - 7 * DAY), end: now },
  { start: new Date(now - 14 * DAY), end: new Date(now - 7 * DAY) },
];
const sqlTime = (d) => `toDateTime('${d.toISOString().slice(0, 19).replace("T", " ")}')`;

async function events({ start, end }) {
  const sql = `SELECT index1 AS user, blob1 AS event, blob2 AS detail, blob3 AS tool, blob4 AS outcome, SUM(_sample_interval) AS n FROM ${DATASET} WHERE timestamp >= ${sqlTime(start)} AND timestamp < ${sqlTime(end)} GROUP BY user, event, detail, tool, outcome FORMAT JSON`;
  return (await api(`/accounts/${ACCOUNT}/analytics_engine/sql`, { method: "POST", body: sql })).data.map(
    (r) => ({ ...r, n: Number(r.n) }),
  );
}

async function visits({ start, end }) {
  const query = `query($a:String!,$s:String!,$from:Time!,$to:Time!){viewer{accounts(filter:{accountTag:$a}){rumPageloadEventsAdaptiveGroups(limit:1,filter:{siteTag:$s,datetime_geq:$from,datetime_lt:$to}){count sum{visits}}}}}`;
  const r = await api("/graphql", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query,
      variables: { a: ACCOUNT, s: SITE_TAG, from: start.toISOString(), to: end.toISOString() },
    }),
  });
  if (r.errors?.length) throw new Error(`Web Analytics: ${r.errors[0].message}`);
  const g = r.data.viewer.accounts[0]?.rumPageloadEventsAdaptiveGroups[0];
  return { visits: g?.sum.visits ?? 0, views: g?.count ?? 0 };
}

async function d1(sql) {
  const r = await api(`/accounts/${ACCOUNT}/d1/database/${D1}/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sql }),
  });
  return r.result[0].results[0];
}

/** Sign-ups made within the period who also made ≥1 MCP call by now count as activated. */
function summarise(rows, laterRows) {
  const users = (pred, list = rows) => new Set(list.filter(pred).map((r) => r.user));
  const sum = (pred) => rows.filter(pred).reduce((a, r) => a + r.n, 0);
  const signups = users((r) => r.event === "signup");
  const callers = users((r) => r.event === "mcp_call", [...rows, ...laterRows]);
  const byTool = {};
  for (const r of rows.filter((r) => r.event === "mcp_call")) {
    byTool[r.tool || "other"] ??= new Set();
    byTool[r.tool || "other"].add(r.user);
  }
  const calls = sum((r) => r.event === "mcp_call");
  const errors = sum((r) => r.event === "mcp_call" && r.outcome === "error");
  return {
    signups: signups.size,
    signupMethods: Object.fromEntries(
      [...new Set(rows.filter((r) => r.event === "signup").map((r) => r.detail))].map((m) => [
        m,
        users((r) => r.event === "signup" && r.detail === m).size,
      ]),
    ),
    activated: [...signups].filter((u) => callers.has(u)).length,
    connections: sum((r) => r.event === "connect"),
    wau: users((r) => r.event === "mcp_call" || r.event.startsWith("skill_")).size,
    toolUsers: Object.fromEntries(Object.entries(byTool).map(([k, v]) => [k, v.size])),
    calls,
    errorRate: calls ? errors / calls : 0,
    skillsCreated: sum((r) => r.event === "skill_created"),
    corrections: sum((r) => r.event === "skill_updated"),
  };
}

const [cur, prev] = await Promise.all(periods.map(events));
const [webCur, webPrev] = await Promise.all(periods.map(visits));
const k = summarise(cur, []),
  p = summarise(prev, cur);
const totals = await d1(
  "SELECT (SELECT COUNT(*) FROM user) users, (SELECT COUNT(*) FROM skills) skills, (SELECT COUNT(DISTINCT userId) FROM skills) usersWithSkill, (SELECT COUNT(DISTINCT userId) FROM oauth_tokens WHERE refreshExpiresAt > strftime('%s','now')*1000) connectedUsers",
);

const day = (d) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const vs = (a, b) => `${a} (avant : ${b})`;
const pct = (x) => `${(x * 100).toFixed(1).replace(".0", "")} %`;
const split = (o) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .map(([n, v]) => `${n} ${v}`)
    .join(", ") || "aucun";

console.log(
  [
    `**Bagaj · du ${day(periods[0].start)} au ${day(periods[0].end)}** (7 jours, comparé aux 7 jours d'avant)`,
    `Visites : ${vs(webCur.visits, webPrev.visits)} · pages vues ${vs(webCur.views, webPrev.views)}`,
    `Inscriptions : ${vs(k.signups, p.signups)} · ${split(k.signupMethods)}`,
    `Activés (inscrits de la semaine avec ≥1 appel MCP) : ${vs(k.activated, p.activated)}`,
    `Utilisateurs actifs de la semaine : ${vs(k.wau, p.wau)}`,
    `Connexions d'un outil IA : ${vs(k.connections, p.connections)}`,
    `Actifs par outil IA : ${split(k.toolUsers)}`,
    `Appels MCP : ${vs(k.calls, p.calls)} · erreurs ${pct(k.errorRate)} (avant : ${pct(p.errorRate)})`,
    `Skills créés : ${vs(k.skillsCreated, p.skillsCreated)} · corrections enregistrées ${vs(k.corrections, p.corrections)}`,
    `Total : ${totals.users} comptes, ${totals.skills} skills (${totals.usersWithSkill} comptes avec au moins un skill), ${totals.connectedUsers} comptes reliés à un outil IA`,
  ].join("\n"),
);
