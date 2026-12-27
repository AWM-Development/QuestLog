# T-222 — Blocked reports are stored as shipped

**Outcome:** shipped
**Branch:** fix/m-bug/t-222-blocked-report-type
**Diff:** 4 files (cli.ts, cli.test.ts, changelog fragment, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Report ingestion stores a report written from the blocked template as `blocked`, and a `won't-fix` one as `wont_fix`. Both were stored as `shipped`.

## Test evidence

Before the fix, `npx vitest run src/cli.test.ts`:

```
× stores the right type for the blocked template      expected 'shipped' to be 'blocked'
× stores the right type for won't-fix                 expected 'shipped' to be 'wont_fix'
× stores the right type for won’t-fix with a curly apostrophe
Tests  3 failed | 10 passed (13)
```

After, `pnpm --filter @questlog/observability test`:

```
Test Files  11 passed (11)
     Tests  64 passed (64)
```

`pnpm lint`: 9 successful, 9 total. `turbo typecheck --filter=@questlog/observability...`: 3 successful. `pnpm build`: 4 successful, 4 total. Other packages' tests and typecheck are left to CI.

## Exit condition check

- Tests, typecheck, lint: above.
- A report built from each template, asserting blocked, won't-fix and shipped: `cli.test.ts`, "report type (T-222)", which reads the templates from disk.

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

Short run, one pass. **Retry log:** 0 retries.

## Anything Alex must decide

None. Reports already stored are not re-ingested (out of scope).
