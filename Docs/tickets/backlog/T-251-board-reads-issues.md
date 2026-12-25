# T-251 — Dashboard board reads issues

Milestone ref: M-AUTOPILOT.35 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-246 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-251-board-reads-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/core/src/services/board.service.ts
  - packages/core/src/services/board.service.test.ts
  - packages/shared/src/validators/board.ts
  - apps/server/src/routers/board.ts
  - Docs/tickets/budget.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, `board.list` builds cards from issues (status from state and labels), keeping the card shape; the card link is the issue.
  2. Keep the 60s cache. Read all issue pages.

Out of scope: Milestone views or writing from the board (archived T-166 to T-169). Visual changes. Importing from `packages/ci`.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - existing board tests pass unedited for `files`
  - with `issues`, fixtures for queued, backlog, in-progress, blocked, gated and done each land in that column
  - a listing with more than one page returns every card

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.35), the wrap-up
  files in `AGENTS.md`, and a ticket report.
