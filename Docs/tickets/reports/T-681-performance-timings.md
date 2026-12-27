# T-681 — Measure tests, build and lore search speed week to week

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-681-performance-timings
**Diff:** 10 files changed, about +1500/-2 lines
**Complexity tier:** not stated on the issue
**Strategy-gate flag:** yes (decided in G-679)

## What shipped

`scripts/measure-performance.sh` times the 20 slowest tests, an uncached build and the three lore searches, writes `tmp/performance.json`, and with `--compare` lists what changed since an earlier result.

## Test evidence

Lint, typecheck and build at the final code:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
dead-code guard passed, no new findings (73 in knip-baseline.json)
```

The whole suite, three times over, in the fifth calibration run (commit `80b1146a`; the later commit changes threshold numbers and documents, and `measure-performance.test.ts` was run again with them):

```
3 of 3 runs finished, 3333 tests seen
flaky: 0, broken: 0, crashes: 0
ci 1390, core 852, web 363, server 361, mcp 228, observability-dashboard 77, observability 57, mcp-stdio 5
✓ src/measure-performance.test.ts (16 tests), at the final code: Tests 16 passed (16)
```

Red first: `lore-search-timings.test.ts` failed with `Failed to load url ./lore-search-timings.js` before the module existed, then 8 passed.

## Exit condition check

- Tests, typecheck, lint: above.
- Two runs on the same commit and machine report no change: two runs at `9eb65cf9` (tests read with `--tests-from` from the suite runs at `80b1146a`, build and search measured) printed `no change`; all 20 ordered pairs of the five calibration runs do too.
- A search slowed on purpose is reported: `measure-performance.test.ts`, "a search slowed on purpose".
- Different kinds of machine are refused: same file, "refuses results from different kinds of machine" and "refuses another machine's result before measuring anything".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The five tests runs took about 35 minutes, most of the ticket. Seeding needed two tries: the plan's vector index was not picked at 20,000 chunks, and the first made-up vocabulary made keyword search take a second.

The first calibration run found `measure-performance.test.ts` failing under Turbo only (`ECONNREFUSED`, no `CLAUDE_CODE_REMOTE`), and one `packages/observability` `cli.test.ts` test failing once in three passes; it did not recur in the 12 passes after.

**Retry log:** 3 retries: 1 environment_setup (Turbo drops the cloud variable), 1 genuine_bug_caught_by_test (a `Date` parameter after Drizzle's migrator), 1 mechanical_lint_typecheck.

## Anything Alex must decide

Two one-line follow-ups outside this plan's files:

- `.gitignore`: add `tmp/performance.json`.
- `turbo.json`, `@questlog/ci#test`: add `CLAUDE_CODE_REMOTE` and `QUESTLOG_PG_PORT` to `passThroughEnv`, and `packages/core/src/db/lore-search-timings.ts` to `inputs`, so a change there reruns the slowed-search test instead of replaying a cached result. The test then no longer needs its fallback.
