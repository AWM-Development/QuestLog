# QuestLog — v1 Milestones (MCP-First)

**Location:** `Docs/milestones/MILESTONES_V1_MCP.md`
**Status:** CANONICAL task source for v1. Agents select work from this file only.
**Supersedes:** `MILESTONES_PT1.md` / `MILESTONES_PT2.md` for v1 sequencing (both retired 2026-07-27, consolidated into `Docs/milestones/MILESTONES_V2.md`).
**Statuses audited:** 2026-07 against commit `ce4eecd` — see `Docs/archive/AUDIT_2026-07.md` for evidence.

## The v1 pivot (June 2026, "Shape C")

v1's primary interface is an **MCP server**, not the web app. A DM talks to their campaign through Claude (or any MCP client) via four tools: `query_lore`, `get_entity`/`list_entities`, `log_session`, `prep_brief`. The only frontend surface kept for v1 is the existing **SourcesPage** (upload → import queue → knowledge base) — un-broken, not rebuilt. Everything else web-facing is deferred to v2 (see final section).

---

## Milestone 1: Foundation — ✅ COMPLETE

All five tasks (scaffolding, DB schema & migrations, tRPC + campaign CRUD, frontend shell, design system) done and verified by the 2026-07 audit. No remaining work. Detail: retired `MILESTONES_PT1.md §Milestone 1` (consolidated into `Docs/milestones/MILESTONES_V2.md`).

## Milestone 2: Import & Knowledge Base — ⚠️ PARTIAL

| Task | Status | Notes |
|---|---|---|
| 2.1 File upload & extraction | ✅ done | Upload-trigger gap closed by T-000, below |
| 2.2 Chunking & embedding | ✅ done | voyage-4-lite, 1024-dim (docs previously said voyage-3) |
| 2.3 Vector similarity search | ✅ **done — closed by Ticket Zero (T-000)** | Real end-to-end retrieval proven against a permanent fixture with the real Voyage API — see below |
| 2.4 Scanned document support (OCR) | ⏸ open, 🧠 **strategy gate** | **Not eligible for nightly execution** until Alex decides the OCR approach in a planning session. Detail: retired `MILESTONES_PT1.md §2.4` (consolidated into `Docs/milestones/MILESTONES_V2.md`) |

**2.3 verification = Ticket Zero (`T-000-verify-vector-search`), incl. the SourcesPage un-break — ✅ shipped (`feat/m-mcp/verify-vector-search`):**
the upload endpoint previously never triggered import processing (`processPendingSources` ran only on server startup or via the manual worker), so uploads sat at `pending` forever while the UI polled. Fixed with an opt-in `autoProcessUploads` flag on `buildApp` (default `false`, so existing mocked tests are unaffected; `main.ts` enables it for the real server). `apps/server/src/test-fixtures/ashfall-primer.md` is the new permanent fixture; `search.e2e.test.ts` proves upload → extract → chunk → embed (real Voyage API) → search returns the semantically relevant, campaign-filtered chunk for distinct queries — a real, asserted discrimination between topics, not just "some result came back." Full detail: `Docs/tickets/reports/T-000-verify-vector-search.md`.

## Milestone 3: Agent Conversation (server substrate) — ✅ DONE (scope narrowed by pivot)

| Task | Status | Notes |
|---|---|---|
| 3.1 Context assembly | ✅ done | Hybrid search (vector + pg_trgm), token budgets, recency blend, confidence score. Underlying search path now proven for real by T-000 |
| 3.2 LLM integration & streaming | ✅ done | Pinned model (`claude-sonnet-4-20250514`) is dated; bump when M-MCP touches this service |
| 3.3 Chat UI | ✅ shipped, now v2 surface | No further v1 work. Code stays in place (audit §3.1) |
| 3.3.5 / 3.3.6 Doc infra + CI | ✅ done | |

Also on main from the pre-pivot era: session editor + entity linking frontends (old M4.1/4.2/4.5) — v2 surfaces, kept in place. Their **server services (`session.service`, `entity.service`) are v1 substrate** for M-MCP.

---

## Milestone M-MCP: The MCP Server — 🎯 THE v1 MILESTONE

**Goal:** `apps/mcp` — a sibling app in the monorepo importing existing services from `apps/server`, exposing five tools over MCP (`query_lore`, `get_entity`/`list_entities`, `list_campaigns`, `log_session`, `prep_brief`). No new business logic where a service already exists; the MCP layer is thin adapters + input validation + the write-back safety pattern.

**PRD ref:** `Docs/PRD.md` §4.2 (context assembly semantics), §4.3 (session log), §4.4 (prep brief), §4.5 (entities). Visual specs: none — this milestone has no UI.

### Tasks

- [x] **M-MCP.0 — Ticket Zero: verify vector search end-to-end** (= task 2.3 closure, see above). *Executed interactively with Alex 2026-07 — validated the pipeline (ticket format, rules, reviewer, CI), not just the code. Headless-readiness probe confirmed: `docker compose up -d && db:migrate && pnpm test` runs clean end-to-end (see `IMPLEMENTATION_NOTES.md`). One new gotcha found: the dev Voyage account is on the free tier (3 RPM without a payment method) — see `IMPLEMENTATION_NOTES.md §Embedding`.*

- [x] **M-MCP.1 — `apps/mcp` scaffold + `query_lore` (read)**
  - Scaffold `apps/mcp` (TypeScript, MCP SDK, stdio transport), wired into pnpm workspace + turbo.
  - `query_lore(campaignId, query, limit?)` → context assembly service (read-only). Returns assembled context: ranked chunks with source attribution + confidence score.
  - Exit: MCP client can call `query_lore` against the T-000 fixture and get relevant chunks back.

- [x] **M-MCP.2 — `get_entity` / `list_entities` (read)**
  - `list_entities(campaignId, type?)` and `get_entity(campaignId, entityId | name)` → entity service (read-only; name lookup reuses pg_trgm fuzzy matching).
  - Exit: both tools return seeded fixture entities; unknown entity returns a well-formed not-found error, not a crash.

- [x] **M-MCP.3 — `log_session` (structured write path)**
  - Writes to the `sessions` table with entity links; chunks + embeds session content into pgvector; runs a **consolidation step** distinguishing *episodic memory* (append-only session log) from *mutable entity state* (updates to entity records).
  - **Safe write-back = preview/confirm/audit:** the tool returns a preview of intended writes; nothing persists until a confirm call; every confirmed write is auditable (what changed, when, from which session).
  - Likely splits into 2–3 tickets at planning time (write path / embed+consolidate / preview-confirm plumbing).
  - Exit: a logged session is retrievable via `query_lore`, its entity links exist, and an unconfirmed preview writes nothing.

- [x] **M-MCP.4 — `prep_brief` (read)**
  - Context assembly scoped to recent sessions + open threads + current entity state (per PRD §4.4 brief components, minus all UI).
  - Exit: brief generated against fixture campaign contains the expected sections.

- [x] **M-MCP.5 — Deploy v1 (MCP server + backend + DB) to dev and production** ✅ **done 2026-07-22.** `questlog-dev` and `questlog-prod` (Fly.io) both deployed and verified against their own Neon branch: schema migrated, pgvector/pg_trgm extensions live, a real write/read/delete round-trip proven through `campaign.create`/`campaign.list`, and prod confirmed to start genuinely clean (no pre-existing rows). One real bug found and fixed en route: `release_command` in both `fly.*.toml` used a repo-root-relative path that doubled against the Dockerfile's `WORKDIR /repo/apps/server`, failing the first dev deploy (PR #73). Sub-tickets: T-023 (readiness audit), T-024 (environment/DB setup), T-025 (dev-only guardrails + prod clean-start check — see that ticket's report addendum for the verification detail). **v1 is fully shipped** — all of M-MCP.0–5 done, `apps/mcp` is reachable against both a local dev checkout and now real hosted infrastructure.
  - M-MCP.0–4 are all shipped — the MCP server itself is feature-complete. Nothing in this repo yet stands it up anywhere Alex can actually point an MCP client at outside a local checkout: no `Dockerfile` for `apps/server`/`apps/mcp`, no deploy workflow, no provisioned dev or prod environment or database. This task closes that gap.
  - Real infrastructure decisions (hosting provider, managed vs. self-hosted Postgres/pgvector, secrets management, backup/DR policy, long-term maintenance ownership) are 🧠 **strategy gates** — an agent may investigate and propose, but never resolve these unilaterally or take an action with real cost/credential/DNS/production-data consequences without Alex present. Automatable prep work (Dockerfiles, CI/CD workflow scaffolding, IaC template files Alex reviews before applying, migration/seed/reset scripts, docs) is normal nightly-eligible work like any other ticket.
  - Splits into multiple tickets at planning time: a read-only deploy-readiness investigation, the actual dev/prod environment + database setup (gated on the investigation's decisions), and a safety-boundary ticket ensuring routine/nightly agents can only ever reach the dev environment and that production starts from a clean database.
  - Exit: production is reachable and serving the real MCP server, or — for any sub-ticket that hits an unresolved 🧠 gate — a complete, concrete todo list exists distinguishing what's already automated from what only Alex can do manually, with every open decision explicitly named rather than defaulted.

### Ordering constraint

M-MCP.0 → M-MCP.1 → (M-MCP.2 anytime after 1) → M-MCP.3 → M-MCP.4 → M-MCP.5. Ticket One (first nightly run) = M-MCP.1.

---

## Deferred to v2 — NOT eligible for any agent selection

No ticket may be written against these, and no agent may select them, regardless of what the retired `MILESTONES_PT1.md`/`PT2.md` (consolidated into `Docs/milestones/MILESTONES_V2.md`) said. Listed by number so there is no ambiguity. Rows 10–19 come from the retired `MILESTONES_PT2.md` (consolidated into `Docs/milestones/MILESTONES_V2.md`). Something that shipped in another form is named in its row; the rest of that row stays deferred:

| Milestone | What it is |
|---|---|
| 4.3 | Post-save processing (session editor pipeline) — the *MCP equivalent* ships as M-MCP.3 (`log_session` + `confirm_log_session`: finalizes the session, links mentioned entities, chunks and embeds it, appends notes to those entities). The web editor has a finalize form (title, number, date, summary, tags), but a web save does not chunk, embed or update entities, and nothing suggests relationship edges |
| 5.1–5.4 | Entity pages, relationships UI, visual relationship map, NER suggestion — MCP covers entity create/read/update/archive (M-MCP.2, M-REMOTE.5, .9, .10), npc↔monster links (T-171), parent/child entities (T-183, T-189) and LLM entity suggestions from ingested text (M-EXTRACT; `confirm_ingest_entities`). Still unbuilt: web entity pages (the Entities route is a placeholder), labelled relationships (`G-055` open), the visual map, and suggestion of new entities from session text |
| 6.1–6.3 | Prep brief UI, secret management, player recaps — `prep_brief` MCP tool (M-MCP.4) covers the v1 need; it returns loose ends and suggested follow-ups empty. For secrets, MCP has DM-only notes (T-161, T-162), tagged `[DM]` in the context text that `query_lore` and the web chat use and returned as a `dmNotes` field by `prep_brief` and `get_entity`; nothing filters them out, and there is no reveal workflow. No player-safe recap exists |
| 7.1–7.3 | At-the-table: map reference (now `MILESTONES_V2.md` Milestone 20, which Alex opened for ticketing on 2026-12-29), combat tracker, quick lookup — MCP has `encounter` (initiative sort, HP changes; M-ENCOUNTER.1), saved and generated encounter rosters (M-GENERATE.1, .2), and lookups through `get_entity` and `query_lore`. Still unbuilt: map reference, a tracker that keeps turn and HP state, and the web quick-lookup bar |
| 8.1–8.3 | Theming, mascot (Ember), style profiles — a campaign stores a theme that the web agent prompt uses, and `apps/web/src/index.css` has theme classes, but nothing applies them; Ember is still an emoji placeholder; no style profiles |
| 9.1, 9.2, 9.4, 9.5, 9.6 | Web-app-only polish (responsive, perf, nav rail, real-campaign testing, TipTap link UI) — the context panel and the chat's conversation drawer become overlays below 1200px, and the rail is already a 56px icon strip; the rest of the tablet layout, perf work and the nav rail redesign are unbuilt, and the link UI is still `window.prompt` |
| 10 | Observability & ops — no product logging with Pino, LLM call log, Sentry or feedback form (10.1–10.4; M-OBS covers the ticket executor, not the product). Parts of 10.5 ship: CI rejects `test.only`/`test.skip`, there is a PR template, migrations run on deploy, and M-CICD.1–3 added dev auto-deploy and smoke tests |
| 11 | Agent safety for the web chat — the system prompt (M3) already guards against invented lore, asks for citations and states retrieval confidence. Still missing: genre-content permission, off-topic redirect, fuller campaign context, a low-confidence threshold and its UI badge |
| 12 | Session autosave resilience — the web editor autosaves to the server and retries a failed save (M4.1, T-691). The `localStorage` draft and restore banner are unbuilt |
| 13 | Destructive-action safety in the web app — MCP's update, archive and lore-correction tools preview and confirm; in the web app, archiving a chat conversation has an Undo toast, but there is no shared confirm dialog or reusable undo |
| 14, 15 | Shortcuts, empty states, onboarding, contextual help — the web app has a few shortcuts (Cmd/Ctrl+Shift+N for session notes, Escape to close) and some empty states, but no shortcut overlay, first-run flow or info popovers. MCP onboarding ships as M-REMOTE.6 (server instructions, `help`) |
| 16 | Global search — unbuilt; the `search.searchSources` procedure searches source chunks only, and no web screen calls it |
| 17 | Import progress streaming — unbuilt; the web app polls source status, and MCP has `get_source_status` |
| 18, 19 | Data export, token budget warnings — unbuilt (the executor's budget guard is not a product feature) |

**Deployment note (2026-07):** the original `9.1–9.6` row bundled *deployment* together with web-app-only polish, written before the MCP-first pivot. Deploying the v1 product (MCP server + backend + DB) is not a v2-deferred concern — it now ships as **M-MCP.5** above, eligible for the normal ticket pipeline like any other v1 work. The remaining `9.x` items (responsive, perf, nav rail, real-campaign testing, TipTap link UI) are genuinely web-app-only and stay deferred.

Already-shipped v2 surfaces (chat UI, session editor, entity linking UI) remain in the repo untouched — maintain green tests, but no feature work.
