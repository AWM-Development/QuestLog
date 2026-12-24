# T-209 — Enforce Alex's must-approve list in CI

Milestone ref: M-AUTOPILOT.15 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-209-human-list-ci

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 6
  - .github/workflows/ci.yml
  - packages/ci/src/guard-utils.ts
  - packages/ci/src/scope-guard.ts
  - scripts/ci-scope-guard.sh
  - .claude/settings.json
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. `packages/ci/src/human-list-guard.ts`: fails a PR into `develop` that matches the list in mandate section 6, by path or content, unless Alex's approval label is present. Covers destructive migrations, auth and secrets, breaking MCP changes, the factory's own controls, and P0 tickets.
  2. Print which rule matched and which file.
  3. A hook denies agents adding that label, by `gh`, REST or GraphQL, because agents share Alex's GitHub identity.

Out of scope: Merging PRs (T-218). Repo settings (Alex only). Reading the contract snapshot (T-211 owns the MCP test).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests cover one PR per list item, an additive migration that passes, and a clean PR that passes
  - tests cover the label clearing the guard, and the hook denying each way of adding it

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.15),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
