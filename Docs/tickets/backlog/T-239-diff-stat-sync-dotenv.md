# T-239 — `sync-diff-stats` never loads `.env`

Milestone ref: M-BUG.16 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: bug

Blocked on: T-182 — must be merged into develop first

Branch: fix/m-bug/t-239-diff-stat-sync-dotenv

Context files (load ONLY these):
  - packages/observability/src/diff-stat-sync.ts
  - packages/observability/src/diff-stat-sync.test.ts
  - packages/observability/src/cli.ts and packages/observability/src/cli.test.ts (T-182's fix and its child-process test)

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `pnpm --filter @questlog/observability sync-diff-stats` stops with "OBSERVABILITY_DATABASE_URL environment variable is required" when the variable is only in `.env`, the gap T-182 closed for `ingest`. Add the same `dotenv.config` call. In `cli.ts`, correct the copied comment, which names `DATABASE_URL`.

Out of scope: changing how the script fails when the variable is set nowhere.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a child-process test, as in T-182, shows the script gets past loading the database when the variable is only in `.env`, without calling GitHub

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.16), the wrap-up
  files in `AGENTS.md`, and a ticket report.
