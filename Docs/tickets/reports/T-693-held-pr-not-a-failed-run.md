# T-693 — A PR waiting for Alex's approval no longer sends a failed-run email

**Outcome:** blocked: one test in a file outside the plan's `Files in scope` still expects the old permissions
**Branch:** feat/m-autopilot/t-693-held-pr-not-a-failed-run
**Diff:** 19 files or so; see the PR
**Complexity tier:** none named (the plan says `Risk: escalate`)
**Strategy-gate flag:** no

## What shipped

Nothing yet. On the branch: the guard reports `passed` or `waiting`, the workflow turns that into the "Must-approve list" commit status and succeeds for a waiting PR, and `readiness` reads "held" from the status.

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
 FAIL  src/deny-approval-label.test.ts > deny-approval-label hook > runs the workflow on every event that can change the answer
 Test Files  1 failed | 33 passed (34)
      Tests  1 failed | 1373 passed (1374)
```

`pnpm lint`, `pnpm typecheck` and `pnpm build` pass. Other packages' tests were left to CI.

## Exit condition check

- All tests green: **not met**, the one test above.
- Typecheck and lint clean: met.
- Guard outcomes (waiting, broken, never passed): `human-list-guard.test.ts`.
- The workflow's step with a stand-in `gh`: `human-list-status.test.ts`.
- A waiting PR with every check green is refused: `merge-pr.test.ts`.
- `readiness` on pending, success, failed check and missing status: `pr-readiness.test.ts`.
- Confirmation on a real held PR: deferred until merged; the steps are in the PR body.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan missed `deny-approval-label.test.ts`, which asserts the workflow contains no "write". Its `test-fixtures/**` entry names a folder that doesn't exist, and `morning-facts.ts` and `write-shift-record.ts` needed no change.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (requiring `PR_LABELS` on every base broke the symlinked-path guard test).

## Anything Alex must decide

- Add `packages/ci/src/deny-approval-label.test.ts` to the plan's `Files in scope`.
