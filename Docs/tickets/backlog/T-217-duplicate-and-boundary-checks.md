# T-217 — Duplicate-code and import-boundary checks

Milestone ref: M-AUTOPILOT.22 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-136, T-212 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-217-duplicate-and-boundary-checks

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 5 (item 6)
  - .github/workflows/ci.yml
  - package.json
  - turbo.json
  - biome.json
  - packages/ci/src/guard-utils.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Duplicate-code detection that fails only on duplication a PR adds in files it changed.
  2. Import boundaries: apps don't import each other; `packages/*` don't import apps. Record existing exceptions in one list.
  3. **Added 2026-12-24:** the scope guard fails, not just warns, when a PR changes a file outside its plan's Files in scope. In a shift the PR carries no ticket file, so read the ticket from `develop`, by the number in the branch name.
  4. Name the chosen tools in the plan before adding them.

Out of scope: Fixing existing duplication: file tickets.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests or fixture runs show a new duplicate and a forbidden import each fail, and an unchanged old duplicate does not

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.22),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
