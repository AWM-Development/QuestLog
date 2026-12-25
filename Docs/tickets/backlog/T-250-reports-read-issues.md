# T-250 — Morning report and shift record read issues

Milestone ref: M-AUTOPILOT.34 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-248 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-250-reports-read-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/issues.ts
  - Docs/tickets/MORNING_REPORT.md
  - .github/workflows/ticket-status-ledger.yml

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, waiting strategy docs, newly filed tickets and blocked tickets come from issues, with issue links.
  2. Confirm the merge ledger still records a PR whose ticket id is an issue number; add a test or note why none is possible.

Out of scope: Changing the report's layout or what it counts.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with `files`, existing tests pass unedited
  - with `issues`, a fixture gate issue appears among the strategy docs in rank order
  - a failed issue read shows a warning in the facts and does not report zero

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.34), the wrap-up
  files in `AGENTS.md`, and a ticket report.
