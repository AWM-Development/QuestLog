# T-212 — One changelog and one notes file per ticket

Milestone ref: M-AUTOPILOT.18 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-210 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-212-changelog-and-notes-fragments

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 4 (Parallel safety)
  - .github/workflows/ci.yml
  - CHANGELOG.md
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/scope-guard.test.ts
  - Docs/tickets/EXECUTOR_ROUTINE.md
  - Docs/tickets/TICKET_SPEC.md
  - AGENTS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Each ticket writes `Docs/changelog.d/T-###.md` and, when needed, `Docs/implementation-notes.d/T-###.md` instead of editing the shared files.
  2. A script folds changelog fragments into `CHANGELOG.md` when a release is cut.
  3. CI guards accept fragments. Update every rule that tells agents to edit the shared files.

Out of scope: Rewriting existing entries. Splitting `IMPLEMENTATION_NOTES.md` by topic (T-180).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - two branches each adding a fragment merge without conflict; paste the run
  - tests cover the fold script and the updated guards

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.18),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
