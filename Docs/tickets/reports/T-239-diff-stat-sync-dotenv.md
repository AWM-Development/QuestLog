# T-239 — `sync-diff-stats` never loads `.env`

**Outcome:** shipped
**Branch:** fix/m-bug/t-239-diff-stat-sync-dotenv
**Diff:** 7 files: the `.env` load, one comment in `cli.ts`, two test files, a new test helper, changelog fragment, this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`diff-stat-sync.ts` loads the repo-root `.env` the way `cli.ts` does. The comment copied into `cli.ts` now names `OBSERVABILITY_DATABASE_URL`. The child-process setup from T-182's test moved into `runScriptInTempRepo` (`test-helpers.ts`), used by both scripts' tests.

## Test evidence

Red, before the `diff-stat-sync.ts` change:

```
FAIL  src/diff-stat-sync.test.ts > sync-diff-stats script — repo-root .env > connects to the database when OBSERVABILITY_DATABASE_URL is set only in .env
+ Unexpected diff-stat sync CLI error: Error: OBSERVABILITY_DATABASE_URL environment variable is required
      Tests  1 failed | 8 passed (9)
```

Green, `vitest run` in `packages/observability`:

```
 Test Files  11 passed (11)
      Tests  66 passed (66)
```

`pnpm lint` and `pnpm typecheck`: 9 of 9 tasks successful. `pnpm build`: 4 of 4 tasks successful.

## Exit condition check

- Tests, typecheck, lint: above.
- Child-process test: the script runs with `all`, the variable removed from its environment and set only in a temporary `.env` pointing at `127.0.0.1:1`. It stops on the refused connection, before the ledger read or any `gh` call.
- Failure with the variable set nowhere: unchanged, covered by a second child-process case.

The new tests have a 60 s limit for a slow `tsx` start. The T-182 tests keep their old limit (T-754).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed tight. 0 retries.

## Anything Alex must decide

None.
