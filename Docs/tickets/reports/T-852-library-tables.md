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

`pnpm lint && pnpm typecheck && pnpm build`: `Tasks: 10 successful`, `10 successful`, `4 successful`. `pnpm test`:

```
ui 50 passed (50)                      mcp-stdio 7 passed (7)
observability-dashboard 79 passed (79) observability 65 passed (65)
server 362 passed (362)                web 330 passed (330)
mcp 275 passed (275)                   ci 1866 passed (1866)
core 1038 passed (1038)
Tasks: 9 successful, 9 total
```

## Exit condition check

- Tests, typecheck, lint: above.
- Migration only adds: `0029_wakeful_paper_doll.sql` creates tables, constraints and indexes and inserts one row; the human-list guard passes.
- Same key twice, same-name entries, monster round trip, malformed spell refused, links from both ends: `rule-library.service.test.ts`.
- One `homebrew` set on an empty database: `db/schema/rule-library.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

0 retries. The plan was complete; no extra context was needed.

## Anything Alex must decide

None.
