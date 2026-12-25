# T-097 — Enable `hnsw.iterative_scan` for campaign-filtered chunk search

**Outcome:** blocked
**Branch:** feat/m-mcp/t-097-enable-hnsw-iterative-scan
**Diff:** 3 code and test files, plus changelog, note and this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`searchService.search` runs its query in a transaction with `hnsw.iterative_scan = 'relaxed_order'` and returns results sorted by score.

## Test evidence

Red, before the code change (`search.service.test.ts`):

```
× sets hnsw.iterative_scan for the query's transaction only
  → expected 'off' to be 'relaxed_order'
× returns rows in score order when the index scan yields them out of order
  → db.select is not a function
Tests  2 failed | 8 passed (10)
```

`pnpm test` after the change (exit 0), filtered to file and total lines:

```
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  193 passed (193)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  57 passed (57)
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/web:test:  Test Files  46 passed (46)
@questlog/web:test:       Tests  262 passed (262)
@questlog/ci:test:  Test Files  27 passed (27)
@questlog/ci:test:       Tests  1078 passed (1078)
@questlog/core:test:  ✓ |core| src/services/context.service.test.ts (19 tests) 467ms
@questlog/core:test:  ✓ |core| src/services/search.service.test.ts (10 tests) 268ms
@questlog/server:test:  Test Files  20 passed (20)
@questlog/server:test:       Tests  228 passed (228)
@questlog/core:test:  Test Files  42 passed (42)
@questlog/core:test:       Tests  791 passed (791)
 Tasks:    8 successful, 8 total
```

`pnpm lint` 9/9 tasks, `pnpm typecheck` 9/9 tasks, `pnpm build` 4/4 tasks.

## Exit condition check

- pgvector version, recorded before any code change: `SELECT extversion FROM pg_extension WHERE extname='vector'` returned `0.8.5`.
- `SET LOCAL` inside `db.transaction()`, no `ALTER SYSTEM`:

```ts
const rows = await db.transaction(async (tx) => {
	await tx.execute(
		sql`SET LOCAL hnsw.iterative_scan = ${sql.raw("'relaxed_order'")}`,
	);
```

- Reproduction (details in `Docs/implementation-notes.d/T-097.md`).

Before the change (index forced):

```
seeded {"target":"2000","background":"30000"}
LIMIT 5: got 5, 5, 3, 5, 4 rows; score-ordered: true
LIMIT 40: got 8, 4, 6, 2, 6 rows; score-ordered: true
```

After the change (index forced):

```
seeded {"target":"2000","background":"30000"}
LIMIT 5: got 5, 5, 5, 5, 5 rows; score-ordered: true
LIMIT 40: got 40, 40, 40, 40, 40 rows; score-ordered: true
```

- Search and context suites pass. `search.e2e.test.ts` changed only its cleanup and was **not run** (no Voyage key; reported as skipped).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Each reproduction run takes about 3.5 minutes, mostly HNSW inserts. One retry, `environment_setup`: the scratch script first pointed at a database name without the package suffix.

## Anything Alex must decide

The duplicate guard fails: `search.service.ts:77-87` repeats `context.service.ts:202-212`. The two selects already shared these lines; wrapping one in a transaction re-indents it, so they count as added. Sharing them needs `context.service.ts`, which is outside `Files in scope`, and a shared helper, which the plan does not allow. The PR stays a draft until the plan is widened or the guard finding is otherwise settled.

Also, `hnsw.max_scan_tuples` stays at its default of 20,000, which bounds how far the scan goes on a much larger table.
