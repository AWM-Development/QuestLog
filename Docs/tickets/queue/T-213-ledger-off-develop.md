# T-213 — Stop the ledger pushing to develop with [skip ci]

Milestone ref: M-AUTOPILOT.19 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-213-ledger-off-develop

Context files (load ONLY these):
  - .github/workflows/ticket-status-ledger.yml
  - Docs/tickets/EXECUTOR_ROUTINE.md § Step 1
  - .claude/commands/lineup.md
  - packages/observability/src/diff-stat-sync.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Store the merge ledger on its own branch instead of committing to `develop`. Direct pushes would be blocked once `develop` is protected.
  2. Point every reader at the new location.
  3. Remove `[skip ci]` from ledger commits. It ended up in the last release's commit message, so GitHub skipped every check on `main`.

Out of scope: Turning on branch protection (Alex only, after this merges). Changing the ledger's format.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `git grep "skip ci" .github` finds nothing
  - tests cover readers using the new location
  - deferred: the first merge after this one writes the ledger without a commit on `develop`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.19),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
