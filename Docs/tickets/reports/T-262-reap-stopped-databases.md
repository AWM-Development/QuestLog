# T-262 — Removing a worktree also removes its stopped database

**Outcome:** shipped
**Branch:** fix/m-bug/t-262-reap-stopped-databases
**Diff:** 4 files (the fix, its tests, a changelog entry, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`scripts/reap-worktree.sh` looks for stopped containers too (`ps -aq`), so reaping a worktree removes its stopped database. It no longer takes a database that is still wanted:

- A locked worktree, a broken `.git` file, or (without `--force`) a state git cannot read is refused before the teardown.
- A stack that another registered worktree also uses is kept; the worktree asked for is still removed. On a case-insensitive disk, a case-only namesake under the other layout used to be refused as unregistered.

## Test evidence

Red, first round (unchanged script): the stopped-stack test received `ps -q` where it expected `down -v` (1 failed, 23 passed).

Red, second round (`ps -aq` only): 10 failed, 26 passed. Failing: locked with and without a reason, locked with a missing folder, `.git` missing, garbage, naming another worktree or a directory, unreadable state, and both shared-name cases. The uncommitted-changes and missing-folder tests guard what already worked.

Green: `lane-databases.test.ts` 36 passed.

```
lint       Tasks: 9 successful, 9 total
typecheck  Tasks: 9 successful, 9 total
build      Tasks: 4 successful, 4 total
ci         Test Files 30 passed (30), Tests 1254 passed (1254)
```

## Exit condition check

- Teardown runs for a stopped stack and not when there is none: two tests with a stand-in `docker`.
- `down` never runs for a locked or broken worktree, a shared stack or uncommitted changes: one test or more for each.
- A registered worktree with a missing folder still gets its stack removed: "tears down the stack of a registered worktree whose folder is gone".
- Cloud databases are dropped as before; the shared-name tests check that only the reaped worktree's go.
- The changed script was run only against test fixtures, never a real Docker stack.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The first fix was one flag; review found it could remove a wanted database, and Alex added the edge cases to the ticket.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (the case-only namesake was refused), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

- Merge approval: this changes a factory control.
- The stacks left by earlier worktrees are still there; clearing them is out of scope.
- A folder removed by hand stays registered until `git worktree prune`, and its stack is still torn down. Only after a prune does the script exit as "already reaped" before the teardown (T-690).
