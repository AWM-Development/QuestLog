# T-150 — `partyId` column on `campaigns`

**Outcome:** shipped
**Branch:** feat/m-mcp/t-150-partyid-fk-on-campaigns
**Diff:** 8 files: one column, a generated migration with its snapshot and journal entry, two tests, three docs
**Complexity tier:** S
**Strategy-gate flag:** yes (resolved by `G-024`)

## What shipped

`campaigns` has a nullable `party_id` (uuid) column with no foreign key and no index. No service, router or tool reads or writes it.

## Test evidence

Red, before the column existed:

```
 FAIL  |core| src/db/schema/campaigns.test.ts > campaigns table > defaults partyId to null
 FAIL  |core| src/db/schema/campaigns.test.ts > campaigns table > lets two campaigns share a partyId that matches no other row
      Tests  2 failed | 5 passed (7)
```

Green:

```
 Test Files  1 passed (1)
      Tests  7 passed (7)
```

`pnpm build`, `pnpm lint`, `pnpm typecheck` and `pnpm test` each exited 0:

```
build.log: Tasks:    4 successful, 4 total
lint.log: Tasks:    9 successful, 9 total
tc.log: Tasks:    9 successful, 9 total
test.log:@questlog/observability:test:  Test Files  11 passed (11)
test.log:@questlog/observability:test:       Tests  64 passed (64)
test.log:@questlog/server:test:  Test Files  22 passed (22)
test.log:@questlog/server:test:       Tests  359 passed (359)
test.log:@questlog/web:test:  Test Files  53 passed (53)
test.log:@questlog/web:test:       Tests  365 passed (365)
test.log:@questlog/mcp:test:  Test Files  36 passed (36)
test.log:@questlog/mcp:test:       Tests  242 passed (242)
test.log:@questlog/mcp-stdio:test:  Test Files  2 passed (2)
test.log:@questlog/mcp-stdio:test:       Tests  5 passed (5)
test.log:@questlog/ci:test:  Test Files  36 passed (36)
test.log:@questlog/ci:test:       Tests  1428 passed (1428)
test.log:@questlog/observability-dashboard:test:  Test Files  15 passed (15)
test.log:@questlog/observability-dashboard:test:       Tests  77 passed (77)
test.log:@questlog/core:test:  Test Files  47 passed (47)
test.log:@questlog/core:test:       Tests  917 passed (917)
test.log: Tasks:    8 successful, 8 total
```

## Exit condition check

- Tests, typecheck and lint: above.
- Migration on a database already at `0026` holding a campaign row, and on a fresh one:

```
== already migrated: questlog_test_core_lane_8cad6ef0
 applied 
      27
Migrations complete.
 applied 
      28
       name        | party_id_null 
 t150-pre-existing | t
== fresh: questlog_test_core_lane_8cad6ef0_t150fresh
Migrations complete.
 party_id    | uuid      | YES
```

- `campaign-scoping.test.ts` and the other existing campaign and entity tests pass unedited. The only test edit is two added cases in `campaigns.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The first edit put the column in `sessions`, because it anchored on the next `createdAt` with the wrong indentation. The generated SQL showed it; the uncommitted migration was deleted and generated again.

**Retry log:** 0 retries on a Red/Green iteration.

## Anything Alex must decide

None.
