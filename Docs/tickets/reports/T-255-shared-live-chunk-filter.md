# T-255 — One filter for a campaign's live chunks

**Outcome:** shipped
**Branch:** chore/m-mcp/t-255-shared-live-chunk-filter
**Diff:** code, tests and the T-097 note: 5 files changed, plus the changelog and this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`continuity.service.ts` and `source.service.ts` use `liveCampaignChunks`, so no hand-written copy of the filter is left in either. A test now fails if the `hnsw.iterative_scan` setting is applied after the query.

## Test evidence

With the `SET LOCAL` moved below the select (`search.service.test.ts`):

```
 FAIL  |core| src/services/search.service.test.ts > searchService > sets the scan option before selecting, and returns rows in score order
AssertionError: expected "spy" to be called at least once
      Tests  1 failed | 9 passed (10)
```

With it back: `pnpm lint` and `pnpm typecheck` each 9 of 9 tasks, and `pnpm --filter @questlog/core test`:

```
 Test Files  45 passed (45)
      Tests  864 passed (864)
```

`source.service.ts` was reformatted after that run; lint and the search and source service tests (32 passed) were rerun. Other packages' tests are left to CI.

## Exit condition check

- Tests, typecheck, lint: above.
- Setting moved after the query fails a test: above.
- Hand-written filter gone from both services: yes. Each matched the same campaign and `status <> 'superseded'`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Short run, nothing unexpected.

**Retry log:** 1 retry: 1 `mechanical_lint_typecheck` (formatter on `source.service.ts`).

## Anything Alex must decide

None. Scope item 4 (the `query_lore` end-to-end test's clean-up) moved to T-752, as it needs a `knip.jsonc` change.
