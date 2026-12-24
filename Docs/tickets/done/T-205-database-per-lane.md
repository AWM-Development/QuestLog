# T-205 — Separate test databases for each lane and package

Milestone ref: M-AUTOPILOT.11 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-192, T-227 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-205-database-per-lane

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 8 (item 3)
  - packages/core/src/db/test-db-url.ts
  - scripts/test-db-names.sh
  - scripts/db-readiness.sh
  - .claude/hooks/session-db-remote.sh
  - .claude/hooks/session-db-local.sh
  - apps/server/src/routers/comment.test.ts
  - packages/observability/vitest.config.ts
  - .github/actions/provision-test-databases/action.yml
  - .claude/rules/db.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. In a cloud session there is one Postgres on :5433, so give each worktree its own database names on that server. Locally, keep the current port per worktree.
  2. Give the server package its own observability test database. Today `comment.test.ts` and `packages/observability` both truncate `questlog_test_observability`, so they fail at random when run together.
  3. Keep names and ports in the one existing source of truth.

Out of scope: Changing production database code. Changing how local Docker containers are named.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - two worktrees on one Postgres run `pnpm test` at the same time and both pass
  - the server and observability suites pass five times in a row when started together
  - unit tests cover the name and port for local, cloud and CI

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.11),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
