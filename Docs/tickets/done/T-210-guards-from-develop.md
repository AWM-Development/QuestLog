# T-210 — Run CI guards from develop's copy

Milestone ref: M-AUTOPILOT.16 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-209 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-210-guards-from-develop

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 12 (step 3)
  - .github/workflows/ci.yml
  - scripts/ci-gate-guard.sh
  - scripts/ci-scope-guard.sh
  - scripts/ci-report-guard.sh
  - scripts/ci-red-check-guard.sh

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Check out `develop`'s copy of the guard code separately and run it against the PR's files, so a PR cannot weaken the guard that judges it.
  2. Apply to every guard, including T-209's.

Out of scope: Changing what any guard checks. Using `pull_request_target`.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test PR branch that edits a guard to always pass still fails that guard; paste the run

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.16),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
