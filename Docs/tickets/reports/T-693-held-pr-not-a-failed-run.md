# T-693 — A PR waiting for Alex's approval no longer sends a failed-run email

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-693-held-pr-not-a-failed-run
**Diff:** 18 files; see the PR
**Complexity tier:** none named (the plan says `Risk: escalate`)
**Strategy-gate flag:** no

## What shipped

A PR that only waits for the `alex-approved` label no longer fails the Human List run. It gets a pending "Must-approve list" commit status, and the morning report and shift record read "held" from that. A broken guard, or a status that can't be set, still fails the job.

## Test evidence

Red, before the implementation (the affected `packages/ci` files):

```
 ❯ src/morning-facts.test.ts (39 tests | 3 failed)
 ❯ src/write-shift-record.test.ts (75 tests | 3 failed)
 ❯ src/human-list-status.test.ts (14 tests | 14 failed)
 ❯ src/pr-readiness.test.ts (56 tests | 12 failed)
 ❯ src/human-list-guard.test.ts (153 tests | 9 failed)
```

The new `merge-pr` tests passed from the start: `merge-pr.ts` needs no logic change.

Green, `pnpm --filter @questlog/ci test`, after merging `develop`:

```
 Test Files  34 passed (34)
      Tests  1374 passed (1374)
```

The changed areas on their own:

```
 ✓ src/merge-pr.test.ts (52 tests)
 ✓ src/write-shift-record.test.ts (75 tests)
 ✓ src/morning-facts.test.ts (39 tests)
 ✓ src/deny-approval-label.test.ts (54 tests)
 ✓ src/pr-readiness.test.ts (56 tests)
 ✓ src/human-list-status.test.ts (14 tests)
 ✓ src/human-list-guard.test.ts (153 tests)
 Test Files  7 passed (7)
      Tests  443 passed (443)
```

`pnpm lint`, `pnpm typecheck` and `pnpm build`: every task successful. Other packages' tests are left to CI.

The permissions test, with the workflow changed and then restored:

```
contents: write            expected [ 'write', 'write' ] to deeply equal [ 'write' ]
job-level write-all added  expected [ 'write', 'write-all' ] to deeply equal [ 'write' ]
permissions: write-all     failed on the missing 'actions: read'
```

## Exit condition check

- All tests green: met for `packages/ci` (above); other packages are left to CI.
- Typecheck and lint clean: met.
- Guard outcomes (waiting, broken, never passed): `human-list-guard.test.ts`.
- The workflow's step with a stand-in `gh`: `human-list-status.test.ts`.
- A waiting PR with every check green is refused: `merge-pr.test.ts`.
- `readiness` on pending, success, failed check and missing status: `pr-readiness.test.ts`.
- Confirmation on a real held PR: deferred until merged; the steps are in the PR body.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The first plan missed `deny-approval-label.test.ts`, which asserted the workflow contained no "write"; it was added to the scope mid-run (#733). The `test-fixtures/**` entry names a folder that doesn't exist, and `morning-facts.ts` and `write-shift-record.ts` needed no change.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (requiring `PR_LABELS` on every base broke the symlinked-path guard test).

## Anything Alex must decide

- This PR is on the must-approve list, so it needs the `alex-approved` label. `Human-list guard` stays red on it, because the guard runs from `develop`'s old copy.
