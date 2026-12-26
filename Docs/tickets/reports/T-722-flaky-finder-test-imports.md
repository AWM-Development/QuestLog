# T-722 — CI fails on `develop`: a test copies a file whose new import it leaves out

**Outcome:** shipped
**Branch:** fix/m-bug/t-722-flaky-finder-test-imports
**Diff:** 1 file changed, +6/-0 lines (`packages/ci/src/find-flaky-tests.test.ts`), plus the wrap-up files
**Complexity tier:** S (the ticket names none)
**Strategy-gate flag:** no

## What shipped

The `script()` helper in `find-flaky-tests.test.ts` now copies `packages/core/src/usage-capture` into the temporary repo with `cpSync` and `recursive: true`, so `guard-utils.ts` resolves its `shift-record.ts` import again.

## Test evidence

Red, before the change (`pnpm --filter @questlog/ci exec vitest run src/find-flaky-tests.test.ts`):

```
 Test Files  1 failed (1)
      Tests  3 failed | 17 passed (20)
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../packages/core/src/usage-capture/shift-record.js' imported from .../packages/ci/src/guard-utils.ts
```

Green, after the change, same command:

```
 Test Files  1 passed (1)
      Tests  20 passed (20)
```

`pnpm --filter @questlog/ci run lint`: `Checked 65 files in 191ms. No fixes applied.`
`pnpm --filter @questlog/ci run typecheck`: `tsc --noEmit` with no errors.

## Exit condition check

- All tests green in the file: 20 of 20 pass (above).
- Typecheck and lint clean for the package (above). The full suite is left to CI.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Tight run. The plan was accurate, and the failing test already existed, so the red step was a single run.

**Retry log:** 0 retries.

## Anything Alex must decide

- This PR touches `packages/ci/`, which is on the must-approve list, so the Human-list guard is expected to stay red until Alex approves. The `alex-approved` label was not added.
