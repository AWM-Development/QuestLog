# T-227 — Database readiness check must notice missing migrations

Milestone ref: M-BUG.12 (`Docs/milestones/MILESTONES_BUGS.md`)

Blocked on: T-192 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P0

Branch: fix/m-bug/t-227-database-readiness-check

Context files (load ONLY these):
  - scripts/db-readiness.sh
  - scripts/test-db-names.sh
  - scripts/executor-env-preflight.sh
  - .claude/hooks/session-db-local.sh
  - .claude/hooks/session-db-remote.sh
  - packages/core/src/db/migrations/meta/_journal.json
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `db_readiness_issue` accepts a database with a single applied migration, so
  one that is missing newer tables is reported ready. The session hooks then skip
  migrating it, and the cloud preflight prints `ENV_OK`.
  1. Compare the number of applied migrations with the matching `_journal.json`.
     The observability database has its own journal.
  2. When some are missing, name the database and give both counts, and let the
     hooks run the migrations instead of skipping them.

Out of scope: Changing database names or ports (T-205). Changing any migration.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests cover none, some and all migrations applied, for both journals
  - a database left one migration behind is brought up to date by the session hook (paste output)

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.12),
  IMPLEMENTATION_NOTES.md § T-192 updated (it records this gap),
  a CHANGELOG.md entry under [Unreleased], morning report written.
  The cloud routine stays off until this is merged.
