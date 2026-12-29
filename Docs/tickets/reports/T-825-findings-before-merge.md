# T-825 — Every PR accounts for its open findings before it merges

**Outcome:** blocked
**Branch:** feat/m-autopilot/t-825-findings-before-merge
**Diff:** 16 files changed
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Nothing yet. The code and docs are written: a merge, and the "ready" the morning report and shift record give a PR, now need a ticket or a reason for each open finding. One test stays red until the plan allows one more file.

`merge-pr.ts` now reaches `packages/ci/src/issues.ts`, so that file has to join the must-approve list in `packages/ci/src/human-list-guard.ts` (and its test), neither of which is in the plan's Files in scope.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build` exit 0. `pnpm exec turbo test --continue --concurrency=2`:

```
@questlog/core:test:       Tests  978 passed (978)
@questlog/server:test:       Tests  360 passed (360)
@questlog/web:test:       Tests  321 passed (321)
@questlog/mcp:test:       Tests  263 passed (263)
@questlog/observability-dashboard:test:       Tests  79 passed (79)
@questlog/observability:test:       Tests  66 passed (66)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/ci:test:       Tests  3 failed | 1646 passed (1649)
 Tasks:    8 successful, 9 total
@questlog/ci:test:  FAIL  src/human-list-guard.test.ts > the code the merge and approval guards load > is all on the must-approve list
@questlog/ci:test: AssertionError: expected [ 'packages/ci/src/issues.ts' ] to deeply equal []
@questlog/ci:test:  FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that tmp/worktrees/t-900 uses
@questlog/ci:test:  FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that .claude/worktrees/t-900 uses
```

The three failures:

- `human-list-guard.test.ts` "is all on the must-approve list": expected `packages/ci/src/issues.ts` to be listed. This is the blocker.
- `lane-databases.test.ts`, the two "keeps a pruned worktree's stack" tests: fail on `develop` too on this machine (T-848).

Red first: before the implementation, the three changed test files gave 31 failed, 192 passed.

## Exit condition check

- Merge refused with an unfiled finding, allowed with a ticket or a reason, refused with an unknown ticket: `merge-pr.test.ts`, through `runCli` with a stub `gh`, which also covers a ticket by someone else, a gate, unreadable issues and a plain `PASS`.
- A held PR with an unfiled finding is not ready: `pr-readiness.test.ts` and `write-shift-record.test.ts`.
- All tests green: not met, see above. Typecheck and lint: clean.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse of `ownIssuesAt` brings `issues.ts` into the merge script's imports, which the plan's file list didn't allow for. A typecheck run as `tsc -b` wrote compiler output beside the sources; it was removed and never committed.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (a size trim reworded a sentence of the routine that a test pins), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

Whether to add `packages/ci/src/human-list-guard.ts` and `human-list-guard.test.ts` to the plan. The change puts `issues.ts` on the must-approve list, so later edits to it wait for Alex.
