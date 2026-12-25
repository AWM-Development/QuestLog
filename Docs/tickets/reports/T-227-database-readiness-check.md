# T-227 — Database readiness check must notice missing migrations

**Outcome:** shipped
**Branch:** fix/m-bug/t-227-database-readiness-check
**Diff:** two scripts, one test file, implementation notes, changelog, milestone, ticket move + report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`db_readiness_issue` compares the applied migration count with the entry count of the journal named by the new `test_db_journal_path`. Behind, ahead and unreadable-journal are all not ready. `ensure_database_provisioned` skips `db:migrate` for an ahead database. Both hooks and the preflight needed no edits: they already call these two functions.

## Test evidence

Before the change, `executor-env-preflight.test.ts` had 18 failures. After it: 53 passed.

Live, in this worktree's own container, after removing the newest migration (row and schema change) from `questlog_test_core` and `questlog_test_observability`:

```
== one behind
core: 21 rows, parent_entity_id columns: 0
observability: 3 rows, ticket_comments: absent
== preflight
ENV_UNHEALTHY: db_migrations: database questlog_test_core has 21 of 22 migrations applied
== session hook
session-db-local.sh: completed in 9s
== after
core: 22 rows, parent_entity_id columns: 1
observability: 4 rows, ticket_comments: ticket_comments
== preflight
ENV_OK
== ahead by one
session-db-local.sh: PROVISIONING FAILED — database questlog_test_core has 23 migrations applied, more than the 22 in .../packages/core/src/db/migrations/meta/_journal.json (migrated from another branch?)
hook exit 1
```

## Exit condition check

- Tests cover none, some (all but one) and all applied, for both journals, plus ahead and unreadable.
- A database one migration behind is brought up to date by the session hook: output above.
- Lint, typecheck, build and tests: see the PR.

## Retry log

0 retries.

## Efficiency notes

Usage/cost capture skipped.

## Not done / not verified

- The remote (cloud sandbox) hook was not run live; it calls the same two functions.
- Equal counts with different migrations still read as ready (noted in IMPLEMENTATION_NOTES § T-192).

## Reviewer verdict

Pending: reviewed on the PR

## Anything Alex must decide

The core migration journal is not in `when` order (0003 is newer than 0004 and some later entries). drizzle can skip those on a partly migrated database. The check now reports that, but cannot repair it, and editing migrations was out of scope.
