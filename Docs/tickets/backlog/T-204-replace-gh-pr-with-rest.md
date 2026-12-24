# T-204 — Replace `gh pr` with REST calls in the pipeline

Milestone ref: M-AUTOPILOT.10 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-192 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-204-replace-gh-pr-with-rest

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 8 (item 2)
  - Docs/tickets/EXECUTOR_ROUTINE.md
  - .claude/commands/lineup.md
  - .claude/commands/promote-execute.md
  - .claude/commands/morning-review.md
  - packages/observability/src/diff-stat-sync.ts
  - packages/observability/src/diff-stat-sync.test.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Replace every `gh pr` and `gh issue` call that a cloud session runs with the equivalent `gh api repos/...` REST call.
  2. Keep the ledger workflow's `gh pr view` as it is: it runs in GitHub Actions, not a cloud session.

Out of scope: Changing what any command reports. Deleting the routine (T-220).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `grep -rnE "gh (pr|issue) " .claude Docs/tickets/*.md packages/*/src` finds no instruction or code that runs one
  - each replacement was run once locally and its output is pasted in the report

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.10),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
