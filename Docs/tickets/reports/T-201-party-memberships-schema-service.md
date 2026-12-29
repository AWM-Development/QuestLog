# T-201 — party_memberships schema, backfill and service

**Outcome:** shipped
**Branch:** feat/m-roster/t-201-party-memberships-schema-service
**Diff:** see the PR
**Complexity tier:** M
**Strategy-gate flag:** yes (the gate, G-044, is resolved)

## What shipped

A `party_memberships` table with a migration that backfills active PCs, and `partyService` (`join`, `leave`, `list`, `history`). Archiving an entity closes its open stint, and the `archive_entity` preview says whether it will.

## Test evidence

```
pnpm lint             Tasks: 10 successful, 10 total
pnpm typecheck        Tasks: 10 successful, 10 total
pnpm build            exit 0
pnpm dead-code:check  exit 0
pnpm test             Tasks: 9 successful, 9 total
@questlog/core                     Test Files 49 passed (49)   Tests  944 passed (944)
@questlog/mcp                      Test Files 37 passed (37)   Tests  252 passed (252)
@questlog/server                   Test Files 22 passed (22)   Tests  360 passed (360)
@questlog/mcp-stdio                Test Files  3 passed (3)    Tests    7 passed (7)
@questlog/ci                       Test Files 36 passed (36)   Tests 1428 passed (1428)
@questlog/web                      Test Files 48 passed (48)   Tests  321 passed (321)
@questlog/ui                       Test Files  5 passed (5)    Tests   44 passed (44)
@questlog/observability            Test Files 11 passed (11)   Tests   66 passed (66)
@questlog/observability-dashboard  Test Files 15 passed (15)   Tests   77 passed (77)
```

```
✓ |core| src/services/party.service.test.ts (18 tests)
✓ |core| src/db/schema/party-memberships.test.ts (4 tests)
✓ |core| src/services/entity.service.test.ts (115 tests)
✓ src/tools/archive-entity.test.ts (6 tests)
```

Red first: before the table and service existed, `vitest run party entity.service` in core reported `Test Files 3 failed (3)` (no `party.service.js`, no `public.party_memberships`).

## Exit condition check

- **Tests, typecheck, lint:** above.
- **Database rejects a second open stint and `left_on` before `joined_on`:** `party-memberships.test.ts`, by constraint name.
- **Backfill:** `party-memberships.test.ts` runs the migration file's own `INSERT` against temporary tables: one open row with null `joined_on` for the active pc, none for the archived pc or the npc.
- **Service cases:** `party.service.test.ts`, 18 tests.
- **Archive and unarchive:** `entity.service.test.ts` ("entityService.archive and the party"); the preview and confirm in `archive-entity.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

**Retry log:** 1 retry, a weak test: the first concurrent-join test still passed with the unique-index translation removed, so it now holds an uncommitted stint in another transaction.

## Anything Alex must decide

- Nothing to decide. `db/schema/index.ts` was outside the plan's scope, so `partyMemberships` is imported from `db/schema/tables.js`; adding it to that export list is a one-line follow-up.
