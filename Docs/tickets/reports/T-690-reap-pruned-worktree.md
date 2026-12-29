# T-690 — Reaping a pruned worktree removes its database stack

**Outcome:** shipped
**Branch:** fix/m-bug/t-690-reap-hand-removed-worktree
**Diff:** `scripts/reap-worktree.sh`, `packages/ci/src/lane-databases.test.ts`, plus this report, a changelog entry and an implementation note
**Complexity tier:** not stated on the ticket
**Strategy-gate flag:** no

## What shipped

Reaping a name whose worktree was deleted and pruned now removes that name's compose project, unless a registered worktree uses it or it was started from a folder other than the name's missing ones. A failed container listing exits 1. A worktree with a relative `gitdir` is no longer refused as broken.

## Test evidence

Red, new tests against the unchanged script:

```
      Tests  6 failed | 39 passed (45)
```

With the case exemption widened on purpose (the `[ -n "$path" ]` condition dropped), then restored:

```
   × ... refuses an unregistered folder whose name only another case has
      Tests  1 failed | 44 passed (45)
```

Review fixes (notes 1, 2, 3 and 5 on the PR), new tests against the script at the reviewed head:

```
      Tests  9 failed | 43 passed (52)
```

One of the nine, the cloud-session case, first failed for an unseeded database list in the test itself; the seed was added with the fix.

Green, `pnpm --filter @questlog/ci test`:

```
   ✓ findFlakyTests > tells steady, alternating and broken tests apart, with real Vitest  4288ms
   ✓ findFlakyTests > reports a failed hook beside a failing test, with real Vitest  853ms
   ✓ findFlakyTests > scripts/find-flaky-tests.sh > runs turbo uncached past failures, writes the report and exits 0  515ms
   ✓ findFlakyTests > scripts/find-flaky-tests.sh > exits 1 when turbo can't start  443ms
   ✓ findFlakyTests > scripts/find-flaky-tests.sh > refuses a time limit the timer can't hold  471ms
   ✓ findFlakyTests > outlives a command that closed its output before exiting  1049ms
   ✓ findFlakyTests > stops at the time limit and leaves no process running  10950ms
   ✓ findFlakyTests > stops the same way when interrupted  6980ms
 Test Files  36 passed (36)
      Tests  1445 passed (1445)
```

`pnpm lint && pnpm typecheck && pnpm build` exited 0:

```
 Tasks:    10 successful, 10 total
 Tasks:    10 successful, 10 total
 Tasks:    4 successful, 4 total
```

`pnpm test` for the other packages was not run: nothing they load changed.

## Exit condition check

- Tests, typecheck, lint: above.
- Pruned stack gets `down -v` for that project only: "tears down the stopped/running stack of a pruned worktree".
- No stack, or a registered worktree sharing the project, means no `down`: "says nothing was removed ...", "keeps a stack with ...", "keeps a pruned worktree's stack that ... uses", "leaves the stack of a namesake under the other layout".

The relative-path test uses a `git` stand-in for `worktree list --porcelain` and `worktree remove`, because git 2.43 cannot handle those two for a relative worktree. No real newer git was run, and the script was not run against a real worktree or container.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's relative-path test needed the stand-in described above. 0 retries.

## Anything Alex must decide

This changes factory controls, so Alex merges the PR.

A cloud session can have the `docker` client with no daemon (this one does), so a failed listing stays quiet there as well as where there is no `docker`. Review note 4 (volumes left with no container) is left: out of the ticket's scope.
