import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Cloudflare Web Analytics (cookieless); the same tag is in index.html. */
const webAnalytics = `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "91b701c5f0cb49c9a0fa2e7164acdd5a"}'></script>`;

function legalPages(): Plugin {
  return {
    name: "legal-pages",
    generateBundle() {
      const labels = {
        en: {
          privacy: "Privacy",
          terms: "Terms",
          support: "Support",
          notice: "Legal notice",
          source: "Source code",
          other: "Français",
          home: "← Bagaj",
          otherPrefix: "/fr",
        },
        fr: {
          privacy: "Confidentialité",
          terms: "Conditions",
          support: "Support",
          notice: "Mentions légales",
          source: "Code source",
          other: "English",
          home: "← Bagaj",
          otherPrefix: "",
        },
      } as const;
      const pages = ["privacy", "terms", "support", "legal-notice"];
      for (const lang of ["en", "fr"] as const)
        for (const page of pages) {
          const prefix = lang === "fr" ? "/fr" : "";
          const l = labels[lang];
          const markdown = readFileSync(
            new URL(`./docs/legal/${lang === "fr" ? "fr/" : ""}${page}.md`, import.meta.url),
            "utf8",
          );
          const title = markdown.match(/^# (.+)$/m)?.[1];
          if (!title) throw new Error(`Missing heading in ${page}.md`);
          const body = renderToStaticMarkup(
            createElement(
              ReactMarkdown,
              {
                remarkPlugins: [remarkGfm],
                urlTransform: (url: string) =>
                  defaultUrlTransform(
                    url.replace(/^(privacy|terms|support|legal-notice)\.md$/, `${prefix}/$1`),
                  ),
              },
              markdown,
            ),
          );
          const titleTag = renderToStaticMarkup(createElement("title", null, title));
          const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${titleTag}<style>body{box-sizing:border-box;max-width:680px;margin:0 auto;padding:24px;font:17px/1.65 system-ui,sans-serif;color:#252525;overflow-wrap:anywhere}h1,h2{line-height:1.2}a{color:#315c59}footer{border-top:1px solid #ddd;margin-top:3rem;padding-top:1rem}footer a{margin-right:1rem;white-space:nowrap}</style></head><body><nav><a href="/">← Bagaj</a></nav><main>${body}</main><footer><a href="${prefix}/privacy">${l.privacy}</a><a href="${prefix}/terms">${l.terms}</a><a href="${prefix}/support">${l.support}</a><a href="${prefix}/legal-notice">${l.notice}</a><a href="https://github.com/Zacaria/bagaj">${l.source}</a><a href="${l.otherPrefix}/${page}" hreflang="${lang === "fr" ? "en" : "fr"}">${l.other}</a></footer>${webAnalytics}</body></html>`;
          this.emitFile({
            type: "asset" as const,
            fileName: `${lang === "fr" ? "fr/" : ""}${page}/index.html`,
            source: html,
          });
        }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === "self-host"
      ? [
          {
            name: "self-host-html",
            transformIndexHtml: {
              order: "pre" as const,
              handler: (html: string) =>
                html.replace(/\s*<!-- bagaj.io only -->[\s\S]*?<!-- \/bagaj.io only -->/g, ""),
            },
          },
        ]
      : [legalPages()]),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) } },
  build: { outDir: "dist" },
  server: {
    proxy: Object.fromEntries(
      ["/api", "/mcp", "/oauth", "/.well-known"].map((path) => [path, "http://localhost:8787"]),
    ),
  },
}));
