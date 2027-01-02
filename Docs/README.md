# QuestLog Documentation

**Last Updated:** 2027-01-02

This folder contains all project documentation and planning artifacts.

**Doc-dating convention:** every living doc below carries a `Last Updated` (or equivalent — "Statuses audited," "Location," etc.) date near the top. Where two docs disagree, the more recently updated one wins — check the date before trusting a cross-reference. Dated snapshot docs (`AUDIT_*.md`, `Docs/tickets/reports/*`, `CHANGELOG.md` entries) are frozen at their date on purpose and are never "corrected" to match later reality — they're history, not spec.

## Files

### Project Definition
- **PRD.md** — Product Requirements Document. The specification for the entire product: features, flows, UX concepts, architecture, non-goals, risks, and milestone plan.
  - Read this first for any feature. Tasks in `Docs/milestones/MILESTONES_V1_MCP.md` reference specific PRD sections.
  - Update this when implementation reveals spec gaps or necessary changes.

- **DESIGN_SYSTEM.md** — Visual design specification. The canonical reference for colors, typography, spacing, components, entity color system, interaction states, animation, themes, and implementation guidance.
  - Read this before any frontend work. It supersedes PRD §5 for all visual/component details.
  - Contains the full CSS token set, component anatomy, and old→new token migration mapping.
  - Covers the entity-driven color system, four-plane depth hierarchy, and hover card interaction spec.

### Architecture & Navigation
- **ARCHITECTURE.md** — Start here to find your way around the repo. A human-navigable map: what lives in each top-level directory, placement rules for where new code goes, the file-count/file-size heuristics used to keep things that way, and a short system-architecture section (MCP tool → router → service → Drizzle request flow, the v1 MCP-first pivot). Read this before `DEVELOPMENT_GUIDE.md` if you're disoriented in the tree, not instead of it — this doc is about *where*, `DEVELOPMENT_GUIDE.md` is about *how*.

### Task Source
- **milestones/MILESTONES_V1_MCP.md** — **Canonical task source for v1 (shipped).** Agents and humans select work from this file only. Describes the June 2026 MCP-first pivot ("Shape C") and the current milestone states (M1–M3 status, the M-MCP milestone tasks, and the explicit "Deferred to v2" list that no ticket may be written against).
- **milestones/MILESTONES_V1_1_MCP.md** — **Canonical task source for v1.1 (in progress).** Created 2026-07-22 (M-REMOTE, M-CICD, M-AUDIT); supplements `MILESTONES_V1_MCP.md` for anything past M-MCP.5.
- **milestones/MILESTONES_V1_2_MCP.md** — **Canonical task source for v1.2 (in progress).** Created 2026-07-25, merged into `develop` 2026-07-26 (M-OBS, M-EFFICIENCY — executor observability & token-spend efficiency); supplements `MILESTONES_V1_1_MCP.md`.
- **milestones/MILESTONES_V2.md** — The deferred v2 task detail, consolidated 2026-07-26 from the retired `MILESTONES_PT1.md`/`PT2.md` (see `Docs/tickets/gated/resolved/G-002-milestone-docs-cleanup-and-ticketing-reference-audit.md`). **Not a live task source** — no ticket may be written against it until Alex explicitly opens v2 planning.

### Development
- **DEVELOPMENT_GUIDE.md** — Coding conventions and patterns: project structure, tooling choices, branching strategy, TDD discipline, code patterns (tRPC, Drizzle, React), error handling, testing layers, and the completion checklist. Read this for "how we write code." For "how work gets picked up and shipped," see the Ticket Pipeline section below — `DEVELOPMENT_GUIDE.md` §3/§9/§10 cover only what's needed for interactive (non-ticket) sessions.
- **implementation-notes/** — Non-obvious implementation decisions, tooling gotchas, and known gaps, one file per area, indexed by its `README.md`. Read the sections relevant to what you're touching. Newer entries are in `implementation-notes.d/`; search both. An area with a page in `wiki/` is read there instead: `AGENTS.md` § "Wrap-up files".
- **implementation-notes.d/** — One note file per ticket, for a decision that isn't obvious from the code. When to write one and when to update a `wiki/` page: `AGENTS.md` § "Wrap-up files".
- **IMPLEMENTATION_NOTES_ARCHIVE.md** — Retired entries from `implementation-notes/`: moved here once their governing milestone shipped and the entry stopped being a live gotcha, or the surface it describes went v2-deferred. Historical record, not required reading. Populated and maintained by the `/archive-implementation-notes` command.
- **wiki/** — The source of the GitHub wiki, published one way on merge to `develop`; edits made on GitHub are overwritten. Format: `wiki/Page-format.md`.
- **STYLE_AUDIT.md** — Repeatable design-token compliance sweep procedure for `apps/web` (hardcoded colors/spacing/radius/shadows vs. token equivalents, copy-pasted style blocks). Invoke whenever a style/consistency audit is needed, ticket or interactive.

### Ticket Pipeline
The live process for getting work done. A nightly executor picks tickets off a queue and ships them as PRs into `develop`; a human writes tickets during interactive planning sessions.

- **tickets/TICKET_SPEC.md** — The exact ticket file format, field-by-field (including `Priority: P0|P1|P2`), plus the branch-naming scheme (`tickets/<milestone-slug>` for ticket-drafting sessions, `feat/<milestone-group>/t-###-<slug>` for implementation) and the full lifecycle (`backlog/` → `queue/` → `in-progress/` → `done/`/`blocked/`).
- **tickets/GATE_SPEC.md** — The gate-stub format for a 🎨/🧠 decision blocking pipeline work, resolved exclusively by `/ungate`.
- **tickets/EXECUTOR_ROUTINE.md** — The night shift's loop, version-controlled here so changes are diffable. The scheduler's own prompt is a two-line pointer that reads this file fresh on every run, so this is the live routine, not a mirror of one — editing it here is what changes the nightly loop. If you're asking "what does the overnight agent actually do," this is the literal answer, step by step.
- **tickets/COMMANDS.md** — Quick-read index of every pipeline slash command (`/executor`, `/promote`, `/promote-execute`, `/lineup`, `/ungate`, etc.) with args and a one-line summary each. Run `/command-help` for the same list from inside a session.
- **tickets/LINEUP_SAMPLE.md** — A worked example of `/lineup`'s report with mock tickets/PRs, for reviewing the output format without running the command.
- **tickets/BLOCKED_TEMPLATE.md** / **tickets/REPORT_TEMPLATE.md** — The two possible session outputs: a blocked report (iteration cap hit, needs Alex's input) or a shipped morning report (PR description).
- **tickets/backlog/**, **tickets/queue/**, **tickets/in-progress/**, **tickets/done/**, **tickets/blocked/**, **tickets/reports/**, **tickets/gated/** — The live ticket and gate state. `queue/` empty = nightly spend is off. `backlog/` holds tickets waiting on a named prerequisite (`Blocked on:` field) or an unresolved decision (`Gated on:` field) before auto-promoting to `queue/`.

### Mockups
- **mockups/README.md** — How visual specs get into the pipeline: generated manually in Claude Design during planning, saved under `mockups/<view>/`, read-only to agents (CI hard-fails any PR touching this directory). A ticket's `Mockup:` field replaces the old 🎨 gate — see this file for the full 🎨-vs-🧠 distinction.

### Historical
- **archive/AUDIT_2026-07.md** — Milestones 1–3 build health and state inventory (audited against commit `ce4eecd`), plus the dead-weight/doc-supersession inventory that seeded the ticket-pipeline migration. Point-in-time, not a living doc — read for its dated findings, don't expect it to track current state past its audit date.
- **archive/AUDIT_2026-07-M4.md** — Milestone 4 (session editor, entity detection & linking, post-save processing, UI component library) state inventory, same methodology and same caveat.
- **milestones-archive/M{X}/** — `PLAN.md` / `REPORT.md` / `DESIGN_SPEC.md` (where applicable) for milestones executed under the old pre-ticket "overnight agent" workflow (a daily plan-implement-review loop, retired 2026-07 in favor of the ticket pipeline once it had proven itself via `M-MCP.0`/`M-MCP.1`). Currently holds M4.1, M4.2, M4.5. Kept for historical reference only — nothing here reflects current process, and none of it should be treated as a template for new work.

### Analysis
- **QuestLog_API_Cost_Model.xlsx** — Token usage and cost estimation for Anthropic API + Voyage AI embeddings.
  - Modular spreadsheet with Assumptions (pricing, usage patterns), Monthly Cost Model (per-operation breakdown), and Summary (total cost scenarios).
  - Update the Assumptions sheet if you change model choices or usage patterns.

### Also see (outside `Docs/`)
- **`CLAUDE.md`** (repo root) — The top-level pointer every session reads first: TDD hard rule, the pointer map into this folder, and the hard rules for autonomous runs (branch model, mockups are read-only, iteration caps).
- **`CHANGELOG.md`** (repo root) — User/developer-facing log of shipped changes, in version sections. Every ticket's definition of done includes a file in `Docs/changelog.d/` (`tickets/TICKET_SPEC.md`), folded in here at release.
- **`.claude/rules/*.md`** — Path-scoped conventions (backend/db/frontend/mcp) that load automatically when matching files are touched — more specific than `DEVELOPMENT_GUIDE.md`, same spirit.

## How to Use These Docs

### Ticket work (the normal case)
Tickets are self-contained by design — a ticket's `Context files:` field is its entire reading list besides `CLAUDE.md` and `.claude/rules/*.md`. If you're executing a ticket, follow `.claude/agents/implementer.md`; you generally don't need to browse this README at all.

### Writing new tickets
Use `.claude/skills/ticket-writer/SKILL.md` to extract a slice of `Docs/milestones/MILESTONES_V1_MCP.md` into ticket files under `tickets/queue/` (or `tickets/backlog/` if it depends on an unmerged prerequisite). Resolve any 🧠 gates and generate any needed mockups *before* the ticket is written — the ticket should need no further human input to execute.

### Interactive (non-ticket) sessions
1. Identify the task — from `Docs/milestones/MILESTONES_V1_MCP.md` if it's v1 scope, or agree explicitly with Alex if not.
2. Read the relevant PRD section (and `DESIGN_SYSTEM.md` for frontend work).
3. Read `DEVELOPMENT_GUIDE.md` for patterns, testing conventions, and the completion checklist (§7).
4. Read what covers the area you're touching: its `wiki/` page, or the older notes (`AGENTS.md` § "Wrap-up files").
5. Follow TDD: tests first, then implementation.
6. Run the code review protocol (`DEVELOPMENT_GUIDE.md` §10 or the `/code-review` skill).
7. Before merge: run through the completion checklist (`DEVELOPMENT_GUIDE.md` §7), open a PR into `develop` (never `main`).

### Updating Docs
- **PRD.md**: Update when the implementation deviates from spec or when you make explicit product decisions.
- **DESIGN_SYSTEM.md**: Update when new components are designed or existing ones change. This is the living visual reference.
- **Docs/milestones/MILESTONES_V1_MCP.md**: Check off completed tasks (ticket work does this: `AGENTS.md` § "Wrap-up files").
- **wiki/** and **implementation-notes.d/**: Update or add to one of them whenever you make a non-obvious technical decision. Which one: `AGENTS.md` § "Wrap-up files".
- **changelog.d/**: Add a file for anything that ships. `CHANGELOG.md` itself changes only at release.
- **DEVELOPMENT_GUIDE.md**: Rarely changes. Update only if tooling or foundational patterns shift.
- **This file**: Update when a doc is added, removed, or changes what it's for — this index is only useful if it's accurate.
