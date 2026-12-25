# T-249 — CI guards judge PRs by committed plan files

Milestone ref: M-AUTOPILOT.33 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-248 — must be merged into develop first

Complexity tier: L

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-249-guards-read-plan-files

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/gate-guard.ts
  - packages/ci/src/human-list-guard.ts
  - packages/ci/src/report-guard.ts
  - packages/ci/src/plan-scope.ts
  - packages/ci/src/merge-pr.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, scope and P0 checks read `Docs/tickets/plans/T-###.md` from the base branch, so a PR cannot widen its own scope or lower its priority.
  2. A ticket branch with no plan file on the base fails the scope check and is on the must-approve list.
  3. The gate check reads the gate and blocker state from issues for the PR's own ticket.
  4. `Docs/tickets/plans/` joins the must-approve paths for any PR that changes code alongside a plan.
  5. With `files`, every guard behaves as before.

Out of scope: Removing the file-based checks. Widening or narrowing the must-approve list beyond the above.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - existing guard tests pass unedited
  - with `issues`, a PR editing its own plan to add a file still fails scope
  - with `issues`, a PR whose plan or issue is P0 needs `alex-approved`
  - an issue lookup that fails makes the check fail

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.33), the wrap-up
  files in `AGENTS.md`, and a ticket report.
