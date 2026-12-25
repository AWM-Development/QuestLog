# T-248 — The shift picker reads issues and committed plans

Milestone ref: M-AUTOPILOT.32 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-246 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-248-picker-reads-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/pick-tickets.ts
  - packages/ci/src/pick-tickets.test.ts
  - packages/ci/src/issues.ts
  - packages/ci/src/plan-scope.ts
  - scripts/start-shift.sh

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, `pick-tickets.ts` takes its tickets from issues. When it is `files`, behaviour is unchanged.
  2. Only open issues opened by `ticketAuthor` and labelled ready are candidates. Issue comments are never read.
  3. Plans live in `Docs/tickets/plans/T-###.md` on develop, committed by the orchestrator: `Priority:` and the `## Plan` section, including Files in scope.
  4. A ticket is P0 if either its plan file or its issue label says P0.

Out of scope: Guards (T-249), morning report (T-250), board (T-251), routine and command text (T-252).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with `files`, the existing picker tests pass unedited
  - with `issues`, an issue opened by another login, one without the ready label and a P0 Alex did not name are each skipped with a reason
  - a failed issue listing picks nothing and prints `PICK_FAILED`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.32), the wrap-up
  files in `AGENTS.md`, and a ticket report.
