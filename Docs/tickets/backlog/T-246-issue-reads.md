# T-246 — Read tickets and gates from GitHub issues over REST

Milestone ref: M-AUTOPILOT.30 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-207 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-246-issue-reads

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/pulls.ts
  - Docs/tickets/TICKET_SPEC.md
  - .claude/rules/testing.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Add `packages/ci/src/issues.ts` beside `pulls.ts`, using `gh api` REST calls only (`gh issue` does not work in cloud shifts): list issues with labels, milestone, author, state and body; read an issue's dependencies.
  2. Map an issue to the fields a ticket has today (id, priority, tier, model, status, gate, blockers). `T-###` in the title wins; otherwise the id is `T-<issue number>`. Pull requests returned by the issues endpoint are dropped.
  3. Add `"ticketSource": "files"` and `"ticketAuthor"` (the repo owner's login) to `Docs/tickets/budget.json`, with one reader for them. Nothing switches on them yet.
  4. Add `scripts/probe-issues.sh`: a read-only check of the list and dependency endpoints that prints what was allowed. Alex runs it once in a cloud session and records the result in this ticket's notes fragment.

Out of scope: Changing the picker, guards, reports or board. Creating or editing issues.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with a fake `gh`, a test maps an issue with each label kind and one `blocked by` dependency to the expected fields
  - a pull request in the listing is not returned as a ticket
  - `ticketSource` is `files` and every existing budget test still passes

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.30), the wrap-up
  files in `AGENTS.md`, and a ticket report.
