# T-828 — A missed shift, audit or email raises an alarm

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-828-routine-watchdog
**Diff:** 10 files changed
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A daily GitHub Actions run checks `develop` for a recent shift record and audit report, and the "Morning email log" issue (#953) for a recent send. When one is missing it fails and opens or adds to one issue, which it closes on recovery. The morning routine now records each confirmed send.

## Test evidence

```
pnpm lint        Tasks: 9 successful, 10 total, then packages/ci after a format fix: no fixes applied
pnpm typecheck   packages/ci tsc --noEmit clean after a test type fix
pnpm build       Tasks: 4 successful, 4 total

 ✓ src/routine-watchdog.test.ts (30 tests) 1849ms
   ✓ realDeps > reads only the records and reports that are on develop  1592ms
 Test Files  1 passed (1)
      Tests  30 passed (30)
packages/ci                Test Files 2 failed | 37 passed (39)
                           Tests 3 failed | 1801 passed (1804)
```

The three failures are the ones `T-826`'s report lists: two "keeps a pruned worktree's stack" tests in `lane-databases.test.ts` (`T-848`) and `measure-performance.test.ts` "a search slowed on purpose", which needs Postgres. Other packages are untouched and were left to CI.

Red: the test file was committed first and failed because `routine-watchdog.ts` did not exist. Green: 24 passed. After review, four future-date tests failed, then 30 of 30 passed. The `packages/ci` totals below the watchdog run are from before the review fix.

## Exit condition check

- All present, each missing, each failed read: `routine-watchdog.test.ts`.
- Typecheck and lint: above.
- Not verified: a real workflow run (after merge, started by hand) and whether GitHub's failure email arrives. The new code has not written to GitHub: its tests use fakes and a stand-in `gh`. The two read calls' queries were tried by hand against the real repository.

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

A small ticket with a complete plan. **Retry log:** 3 retries: 1 mechanical_lint_typecheck (mock types in the test helper, and formatting), 1 mechanical_lint_typecheck (CI's dead-code check failed on an export only its own file used; not run locally before the push), 1 genuine_bug_found_in_review (a future-dated shift record or audit counted as recent).

## Anything Alex must decide

- Nothing blocking. Choices the plan left open: a time more than an hour ahead counts as missing; a failed update of the issue exits 1 when something is missing and 2 when all ran.
- The alarm will report the email daily until `T-823` is done, as expected.
