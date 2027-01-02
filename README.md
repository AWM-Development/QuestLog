# QuestLog

A single-user AI campaign manager for tabletop RPG dungeon masters, built as an **MCP server**. Connect it to Claude — locally via Claude Desktop, or remotely as a Claude.ai Custom Connector, no local checkout required — and manage a campaign entirely from chat: ingest campaign material (pasted text or attached documents), query it as lore, log sessions, author NPCs/locations/factions/items/arcs, run encounters and track inventory, all backed by a Postgres + `pgvector` knowledge base.

QuestLog is live: `questlog-dev`/`questlog-prod` run on Fly.io against Neon Postgres, and either is reachable as a remote MCP endpoint once connected. See [Connecting to QuestLog](#connecting-to-questlog) below.

> **Status:** Active development. A solo project, built largely by AI agents working from written tickets. The repo shows both the product and [how it gets built](#how-i-build-this).

---

## Architecture

QuestLog is a TypeScript monorepo managed with **pnpm workspaces** + **Turborepo**.

```
questlog/
├── apps/
│   ├── server/                  → Fastify + tRPC backend; also mounts the remote MCP
│   │                              transport (OAuth 2.1 shim + Streamable HTTP `/mcp`)
│   ├── mcp-stdio/               → MCP server over stdio, for a local Claude Desktop
│   └── web/                     → React + Vite frontend. SourcesPage (document
│                                  library/upload) is the only actively maintained
│                                  feature; chat, session editor and campaign list
│                                  predate the MCP pivot and wait for v2. Playwright
│                                  tests are in e2e/
├── packages/
│   ├── core/                    → Domain layer: DB, services, shared backend lib
│   ├── mcp/                     → MCP tool definitions, shared by both transports
│   ├── shared/                  → Shared types and Zod validators
│   ├── ui/                      → React components for the web app
│   ├── observability/           → Store for agent usage and cost records
│   └── ci/                      → CI guards, merge and shift scripts
└── Docs/                        → PRD, milestones, design system, wiki
```

More on where things live, and where new code goes: [`Docs/ARCHITECTURE.md`](Docs/ARCHITECTURE.md).

**Stack at a glance**

| Layer | Tech |
|---|---|
| MCP interface | `@modelcontextprotocol/sdk` — stdio (local) and Streamable HTTP (remote) transports |
| Remote auth | Minimal single-user OAuth 2.1 shim (Protected Resource Metadata, Dynamic Client Registration, `/authorize`, `/token`) for Claude.ai's Custom Connector handshake |
| Backend | Fastify, tRPC, TypeScript (ESM) |
| Database | Postgres 16 + `pgvector` (Docker locally; Neon in dev/prod) |
| ORM / migrations | Drizzle ORM + drizzle-kit |
| Embeddings | Voyage AI (1024-dim) |
| Agent-facing tools | Hybrid vector + `pg_trgm` keyword search, entity extraction, session logging |
| Ingestion | `pdf-parse`, `mammoth`, custom chunker |
| Frontend (legacy surface) | React, Vite, TypeScript, tRPC client |
| Hosting | Fly.io (`apps/server`), Neon (Postgres) |
| Testing | Vitest (unit/integration), Playwright (e2e) |
| Lint/format | Biome |

**How a request flows**

1. An MCP client (Claude Desktop over stdio, or Claude.ai over the remote Streamable HTTP transport) calls a tool — e.g. `list_campaigns` to find a campaign, then `query_lore`, `log_session`, `ingest_text`, or `create_entity`.
2. `packages/mcp`'s tool handlers validate input (Zod) and delegate to `packages/core` services — the same services whether the call arrived over stdio (`apps/mcp-stdio`) or remote HTTP (`apps/server`'s `/mcp` route).
3. Services query/write Postgres directly, including hybrid vector (`pgvector`) + keyword (`pg_trgm`) search over campaign content embedded via Voyage.
4. A structured result (text + citations, a preview/confirm token, or a created record) returns to the client, which the agent uses to respond in the conversation.

The web app's SourcesPage is a second way to upload documents into the same backend.

---

## Connecting to QuestLog

QuestLog is an MCP server first — most readers who want to actually *use* it (not build it) want one of these two paths, not a local dev setup:

- **Remote, no checkout needed:** connect `questlog-dev`/`questlog-prod` (hosted on Fly.io) as a Custom Connector in a Claude.ai Project. This is the primary way QuestLog is meant to be used post-v1.1. Requires the OAuth shim's shared passphrase (`MCP_ACCESS_PASSPHRASE`) — see `Docs/DEPLOY_SETUP_CHECKLIST.md` for the connector setup steps.
- **Local, via Claude Desktop over stdio:** clone the repo, build `apps/mcp-stdio`, and point Claude Desktop's config at it. Full walkthrough — prerequisites, build, Claude Desktop config, first conversation, troubleshooting — lives in **[`apps/mcp-stdio/README.md`](apps/mcp-stdio/README.md)**.

Once connected, start with the `list_campaigns` tool (or ask Claude to call it) to find a `campaignId`, then `query_lore`, `log_session`, `ingest_text`, `create_entity`, etc. A fresh connection also surfaces a short onboarding summary automatically, and the `help` tool returns it again on demand.

## Running the Project

The steps below are for **developing QuestLog itself** — building/testing the code, or running the legacy web app. If you just want to *use* QuestLog from Claude, see [Connecting to QuestLog](#connecting-to-questlog) above instead.

### Prerequisites

- **Node.js** ≥ 20
- **pnpm** 9.15.5 (the repo pins this via `packageManager`)
- **Docker** (for the Postgres + pgvector container)
- API keys: **Anthropic** and **Voyage AI**

### Setup

```bash
# 1. Install deps
pnpm install

# 2. Configure environment
cp .env.example .env
# Fill in ANTHROPIC_API_KEY and VOYAGE_API_KEY, and set MCP_ACCESS_PASSPHRASE
# to sign in to the web app

# 3. Start Postgres (pgvector/pg16) on port 5433
docker compose up -d

# 4. Run database migrations
pnpm --filter @questlog/server db:migrate
```

### Development

```bash
# MCP server (stdio) — see apps/mcp-stdio/README.md for the full setup + Claude Desktop config
pnpm --filter @questlog/mcp-stdio build
pnpm --filter @questlog/mcp-stdio smoke   # verify the built server boots and lists its tools

# Legacy web app (SourcesPage is the only actively maintained page) + its API
pnpm dev

# Or run individually
pnpm --filter @questlog/web dev      # Vite on :5173
pnpm --filter @questlog/server dev   # Fastify on :3000 (override with PORT in .env)
```

**Local URLs**

| What | URL |
|------|-----|
| **Web app (open in the browser)** | [http://localhost:5173](http://localhost:5173) |
| **API** | [http://localhost:3000](http://localhost:3000) |
| **tRPC HTTP** | `http://localhost:3000/trpc` (the web app reaches it through its own address) |
| **Remote MCP endpoint (local server)** | `http://localhost:3000/mcp` — Streamable HTTP transport, requires a bearer token from the OAuth shim |

The web app signs you in with `MCP_ACCESS_PASSPHRASE`; without it sign-in fails with a server error. It calls the API by relative address, and Vite forwards `/api` and `/trpc` to `http://localhost:3000`. For an API elsewhere, run the web app's own dev script (`pnpm dev` does not pass the variable through):

```bash
API_PROXY_TARGET=http://localhost:3001 pnpm --filter @questlog/web dev
```

**If the UI shows “Failed to load campaigns” / cannot connect:** the web app is up but the API is not. Check the terminal for `EADDRINUSE` (port **3000** already taken by another process — stop it, e.g. `lsof -i :3000` and kill the PID, or set `PORT` in `.env` and point the web app at it with `API_PROXY_TARGET`, above).

### Common commands

```bash
pnpm test            # Vitest across all packages
pnpm typecheck       # tsc --noEmit across the monorepo
pnpm lint            # Biome
pnpm build           # Production build (turbo)

pnpm --filter @questlog/server db:generate       # Generate a new migration
pnpm --filter @questlog/server db:studio         # Drizzle Studio
pnpm --filter @questlog/server process-imports   # Run the ingestion pipeline
pnpm --filter @questlog/server exec tsx scripts/verify-mcp-remote.ts <base-url>  # Exercise the full remote MCP flow against a deployed instance
```

---

## How I Build This

QuestLog is also an experiment in having AI agents build a non-trivial codebase without losing the plot. The approach is **Spec-Anchored AI Development** (SAAD): an agent is a fast, capable executor, but it needs durable written specifications or it will drift, re-litigate decisions and invent inconsistent patterns.

### The five rules

1. **Docs before code.** Features start in [`Docs/PRD.md`](Docs/PRD.md) and are broken into [milestones](Docs/milestones/), then into tickets with a stated scope and a machine-checkable exit condition. Tickets are [GitHub issues](https://github.com/AWM-Development/QuestLog/issues).
2. **The agent executes a defined scope.** A plan names the files it may touch and the existing code to reuse.
3. **Humans decide the ambiguous things.** An open design or strategy question becomes a gate. Agents skip gated work until I've made the call.
4. **Enforcement is code, not good intentions.** Tests come first (red, green, refactor). CI runs typecheck, lint, tests and custom guards, and hooks stop agents from doing what they shouldn't.
5. **The loop gets closed.** A change ships with its changelog entry and updates any wiki page it makes wrong.

### The night shift

By day, a **planner** on Opus writes the plans for the next tickets. Unattended shifts then work through them:

1. An **orchestrator** finishes unfinished work first, then picks planned tickets that don't share files.
2. **Implementers** work in parallel, each in its own git worktree, and open pull requests.
3. A **reviewer** that never saw the implementation judges each PR against [`REVIEW.md`](REVIEW.md) and merges it into `develop`, which deploys to the dev environment.
4. A **morning report** tells me what happened and what needs me.

Shifts have hard time, spend and ticket limits. Some changes always wait for my approval, including destructive migrations, auth and deploy config, breaking MCP changes and the pipeline's own controls. Only I release to `main`, which deploys to production. The full rules are in [`Docs/AUTOPILOT_MANDATE.md`](Docs/AUTOPILOT_MANDATE.md).

### Where to look

- **[`AGENTS.md`](AGENTS.md)**: the standing instructions every agent session reads. Start here.
- **[The wiki](https://github.com/AWM-Development/QuestLog/wiki)**: how the pipeline works and why. Pages for the rest of the codebase are still being written.
- **[`Docs/PRD.md`](Docs/PRD.md)**: the product spec.
- **[`Docs/milestones/`](Docs/milestones/)**: the roadmap, one file per version.
- **[`Docs/DEVELOPMENT_GUIDE.md`](Docs/DEVELOPMENT_GUIDE.md)**: coding conventions and testing discipline.
- **[`Docs/DESIGN_SYSTEM.md`](Docs/DESIGN_SYSTEM.md)**: visual tokens and component patterns.

---

## License

**Copyright © 2026 Alexander Meyer. All rights reserved.**

This repository is published for viewing as a portfolio and methodology reference. No license is granted to use, copy, modify, distribute, or run this software, in whole or in part, for any purpose.

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.
