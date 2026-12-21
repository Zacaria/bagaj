<div align="center">

<img src="docs/img/hero.png" alt="Bagaj: a « my voice » skill, versioned and served to every AI you use" width="100%">

# Bagaj

**Your writing voice, in every AI you use.**

Bagaj keeps a « my voice » skill (Agent Skills `SKILL.md`) and hands it to Claude, ChatGPT or Gemini through a remote MCP connector. Your AI writes; Bagaj stores, versions and serves the skill.

[![Site](https://img.shields.io/badge/site-bagaj.io-8fc39d?labelColor=0b0d0b)](https://bagaj.io)
[![Remote MCP](https://img.shields.io/badge/remote_MCP-bagaj.io%2Fmcp-8fc39d?labelColor=0b0d0b)](https://bagaj.io/connect)
[![Runs on Cloudflare](https://img.shields.io/badge/runs_on-Cloudflare_Workers_%2B_D1-ff6b35?labelColor=0b0d0b)](docs/ARCHITECTURE.md)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-f1ecdf?labelColor=0b0d0b)](LICENSE)

[Install](#install) · [Features](#features) · [Self-host](docs/self-host.md) · [Architecture and API](docs/ARCHITECTURE.md) · [Product decisions](IDEA.md)

</div>

## Install

Add this connector URL to your AI:

```
https://bagaj.io/mcp
```

Sign in when your AI asks, then give it a few of your texts and say « learn my voice ». [bagaj.io/connect](https://bagaj.io/connect) walks you through Claude, Claude Code, Codex, ChatGPT, Gemini CLI and GitHub Copilot, and gives a prompt a coding agent can run to add Bagaj by itself. The old address `https://backpack.chtatar-zacaria.workers.dev/mcp` keeps working.

## Features

<img src="docs/img/demo.gif" alt="Copying the connector URL, opening a skill and reading the change the AI just saved" width="100%">

### Your AI writes the skill, Bagaj keeps it

Your AI drafts your « my voice » skill in plain Markdown from your own texts and saves it to Bagaj. Every AI you connect loads the same skills, so a reply written in Claude and a post written in ChatGPT sound like the same person.

<img src="docs/img/feature-skills.png" alt="Skills page listing my-voice, my-voice-client-email and my-voice-newsletter" width="100%">

### Every change is a version you can read

Correct your AI once (« sign my client emails Maya · Atelier Terre ») and it updates the skill. Each save becomes a version with its note and a line-by-line diff of what changed.

<img src="docs/img/feature-history.png" alt="History tab showing version 2 of my-voice-client-email with the new sign-off as a diff" width="100%">

### One URL for every AI

Copy the connector URL, or paste the setup prompt into a coding agent. Skills follow the open Agent Skills format, so they are never locked to one AI.

<img src="docs/img/feature-connect.png" alt="Connect page with the connector URL https://bagaj.io/mcp and the setup prompt" width="100%">

### You decide what your AI may save

Let your AI save feedback and show you the change, or ask you first. Short verbatim excerpts from your texts stay off until you allow them, and any connected app can be disconnected. Skills are stored encrypted at rest and sent only to the AI you connect; your data is never used for training.

<img src="docs/img/feature-settings.png" alt="Settings page with plan usage, update mode, verbatim excerpts switch and connected apps" width="100%">

<sub>All visuals use a fictional account (Maya, a ceramics studio) on a local demo server, not real user data. The change in the history was saved by a real Claude Code session through the MCP connector.</sub>

## Objective

By 31 January 2027, 10 people each have a « my voice » skill and have used it on at least 3 real texts.

## Self-host and develop

Bagaj runs on one Cloudflare Worker with a D1 database; the free Workers plan is enough to start. [docs/self-host.md](docs/self-host.md) covers local development, deploying your own copy, the optional secrets (Google sign-in, Stripe, admin grants) and CI deploys.

## Licence

Copyright (C) 2026 HAVESOMECODE.

Bagaj is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). If you run a modified version for other people over a network, you must offer them its source code.

A commercial licence without the AGPL obligations is available for companies: write to z@havesomecode.io.

Contributions are welcome under the contributor agreement in [`CONTRIBUTING.md`](CONTRIBUTING.md).
