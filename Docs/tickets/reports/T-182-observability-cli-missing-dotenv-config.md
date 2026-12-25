# T-182 — observability ingest CLI never loaded `.env`

**Outcome:** shipped
**Branch:** fix/m-bug/t-182-observability-cli-missing-dotenv-config
**Diff:** 4 files: `cli.ts`, `cli.test.ts`, changelog fragment, this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`cli.ts` loads the repo-root `.env` the way `db/migrate.ts` does, so the `ingest` script sees `OBSERVABILITY_DATABASE_URL` without a shell export.

## Test evidence

Red, before the `cli.ts` change:

```
FAIL  src/cli.test.ts > ingest script — repo-root .env (T-182) > ingests when OBSERVABILITY_DATABASE_URL is set only in .env
+ Observability ingestion skipped — OBSERVABILITY_DATABASE_URL environment variable is required
     Tests  1 failed | 5 passed (6)
```

Green, `pnpm --filter @questlog/observability test`:

```
 Test Files  11 passed (11)
      Tests  57 passed (57)
```

`pnpm lint` and `pnpm typecheck`: 9 of 9 tasks successful. `pnpm build`: 4 of 4 tasks successful.

## Exit condition check

- Tests, typecheck, lint: above.
- `.env`-only value is used: the new test runs the real script as a child process, with the variable removed from its environment and set only in a temporary `.env`.
- Graceful degradation: the existing cases pass unmodified. A second new child-process case covers neither the shell nor `.env` setting it (warning, exit 0).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed tight. 0 retries.

## Anything Alex must decide

None.
