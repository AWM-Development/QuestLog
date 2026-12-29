# T-825 — Every PR accounts for its open findings before it merges

**Outcome:** blocked
**Branch:** feat/m-autopilot/t-825-findings-before-merge
**Diff:** 18 files changed
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A merge, and the "ready" the morning report and shift record give a PR, now need a ticket or a reason for each open review finding. `issues.ts`, which the merge script now loads, joins the must-approve list.

## Test evidence

After the review fixes, `pnpm lint` and `pnpm typecheck` exit 0, and the full `packages/ci` run gave:

```
 FAIL  src/executor-env-preflight.test.ts > scripts/executor-env-preflight.sh > with no `timeout` on PATH > gives up on a hung git after the limit
 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that tmp/worktrees/t-900 uses
 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that .claude/worktrees/t-900 uses
 FAIL  src/morning-facts.test.ts > gatherFacts > starts a trial's list with the record's merge order, open PRs only
 FAIL  src/morning-facts.test.ts > gatherFacts > says what each open PR waits for
 FAIL  src/morning-facts.test.ts > gatherFacts > leaves a PR the guard can't check unfinished, and reports the rest
 Test Files  3 failed | 34 passed (37)
      Tests  6 failed | 1660 passed (1666)
```

- `morning-facts.test.ts`: a fixture passes a PR with a ready marker and no verdict comment, which no longer counts. The file is outside this change until that is settled.
- `lane-databases.test.ts`: fail on `develop` too on this machine (T-848).
- `executor-env-preflight.test.ts`: a timing limit, missed under load; it passes run alone.

Other packages were left to CI. Red first: before the first implementation, 31 failed and 192 passed; before the review fixes, 14 failed and 227 passed.

## Exit condition check

- Merge refused with an unfiled finding, allowed with a ticket or a reason, refused with an unknown ticket: `merge-pr.test.ts`, through `runCli` with a stub `gh`, which also covers a ticket by someone else, a gate, unreadable issues and a plain `PASS`.
- A held PR with an unfiled finding is not ready: `pr-readiness.test.ts` and `write-shift-record.test.ts`.
- All tests green: not met until the `morning-facts.test.ts` fixture is updated. Typecheck and lint: clean.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse of `ownIssuesAt` brings `issues.ts` into the merge script's imports, which the plan's file list didn't allow for. A typecheck run as `tsc -b` wrote compiler output beside the sources; it was removed and never committed.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (a size trim reworded a sentence of the routine that a test pins), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

None. One line in `packages/ci/src/morning-facts.test.ts`, outside the plan, needs the orchestrator's go-ahead.
