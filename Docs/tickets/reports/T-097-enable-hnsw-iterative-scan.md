# T-097 — Enable `hnsw.iterative_scan` for campaign-filtered chunk search

**Outcome:** shipped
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

`pnpm test` after the change (exit 0):

```
core                     Test Files 42 passed   Tests  791 passed
server                   Test Files 20 passed   Tests  228 passed
mcp                      Test Files 34 passed   Tests  193 passed
mcp-stdio                Test Files  2 passed   Tests    5 passed
ci                       Test Files 27 passed   Tests 1078 passed
observability            Test Files 11 passed   Tests   57 passed
observability-dashboard  Test Files 15 passed   Tests   77 passed
web                      Test Files 46 passed   Tests  262 passed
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

Nothing required. `hnsw.max_scan_tuples` stays at its default of 20,000, which bounds how far the scan goes on a much larger table.
