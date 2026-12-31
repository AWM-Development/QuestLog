# T-852 — Rules library: tables and service

**Outcome:** shipped
**Branch:** feat/m-compendium/t-852-library-tables
**Diff:** 17 files changed, mostly the generated migration snapshot
**Complexity tier:** not set on the ticket
**Strategy-gate flag:** yes

## What shipped

Three tables (`rule_sets`, `rule_entries`, `rule_entry_links`), their Zod schemas and `ruleLibraryService`. The migration adds the `homebrew` rule set.

## Test evidence

Red before the implementation (the three affected files):

```
 Test Files  3 failed (3)
      Tests  3 failed | 6 passed (9)
```

The service test file could not load (no service module); the other failures were `relation "rule_sets" does not exist` and the missing indexes. Green after: `Tests  20 passed (20)`.

Final `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`:

```
$ pnpm lint
Tasks:    10 successful, 10 total
$ pnpm typecheck
Tasks:    10 successful, 10 total
$ pnpm build
Tasks:    4 successful, 4 total
$ pnpm test
@questlog/ui:test:  Test Files  6 passed (6)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/core:test:  ✓ |truncate-lock| src/db/global-setup.test.ts (7 tests) 550ms
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/observability-dashboard:test:  Test Files  16 passed (16)
@questlog/observability-dashboard:test:       Tests  79 passed (79)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  65 passed (65)
@questlog/core:test:  ✓ |core| src/db/schema/rule-library.test.ts (2 tests) 460ms
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  362 passed (362)
@questlog/core:test:  ✓ |core| src/services/rule-library.service.test.ts (11 tests) 606ms
@questlog/web:test:  Test Files  48 passed (48)
@questlog/web:test:       Tests  330 passed (330)
@questlog/ci:test:  Test Files  40 passed (40)
@questlog/ci:test:       Tests  1866 passed (1866)
@questlog/mcp:test:  Test Files  38 passed (38)
@questlog/mcp:test:       Tests  275 passed (275)
@questlog/core:test:  Test Files  51 passed (51)
@questlog/core:test:       Tests  1038 passed (1038)
Tasks:    9 successful, 9 total
```

## Exit condition check

- Tests, typecheck, lint: above.
- Migration only adds: `0029_wakeful_paper_doll.sql` creates tables, constraints and indexes and inserts one row; the human-list guard passes.
- Same key twice, same-name entries, monster round trip, malformed spell refused, links from both ends: `rule-library.service.test.ts`.
- One `homebrew` set on an empty database: `db/schema/rule-library.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

0 test retries. One `mechanical_lint_typecheck` fix: the duplicate guard flagged the repeated column block, so the two new tables share a local `ruleTimestamps()` helper in `tables.ts`, which the plan did not list. `db:generate` reports no schema change from it.

## Anything Alex must decide

Nothing to decide. For the orchestrator: `Docs/wiki/` gained database pages during this run (T-676), and they are outside this plan's files, so they do not mention the rules library yet. Neither page is made wrong by this change.
