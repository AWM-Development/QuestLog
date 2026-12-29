# T-825 — Every PR accounts for its open findings before it merges

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-825-findings-before-merge
**Diff:** 19 files changed
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A merge, and the "ready" the morning report and shift record give a PR, now need a ticket or a reason for each open review finding. `issues.ts`, which the merge script now loads, joins the must-approve list.

## Test evidence

`pnpm lint` and `pnpm typecheck` exit 0, and the full `packages/ci` run gave:

```
 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that tmp/worktrees/t-900 uses
 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that .claude/worktrees/t-900 uses
 Test Files  1 failed | 36 passed (37)
      Tests  2 failed | 1681 passed (1683)
```

Both fail on `develop` too on this machine (T-848). Other packages were left to CI.

Red first: before the first implementation, 31 failed and 192 passed; before the review fixes, 14 failed and 227 passed.

## Exit condition check

- Merge refused with an unfiled finding, allowed with a ticket or a reason, refused with an unknown ticket: `merge-pr.test.ts`, through `runCli` with a stub `gh`, which also covers a ticket by someone else, a gate, unreadable issues and a plain `PASS`.
- A held PR with an unfiled finding is not ready: `pr-readiness.test.ts` and `write-shift-record.test.ts`.
- All tests green: in CI; the local exceptions are named above. Typecheck and lint: clean.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse of `ownIssuesAt` brings `issues.ts` into the merge script's imports, which the plan's file list didn't allow for. A typecheck run as `tsc -b` wrote compiler output beside the sources; it was removed and never committed.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (a size trim reworded a sentence of the routine that a test pins), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

None.
