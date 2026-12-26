# T-262 — Removing a worktree also removes its stopped database

**Outcome:** shipped
**Branch:** fix/m-bug/t-262-reap-stopped-databases
**Diff:** 4 files (the fix, its tests, a changelog entry, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`scripts/reap-worktree.sh` looks for stopped containers too (`ps -aq`), so reaping a worktree removes its stopped database's container, volume and network.

## Test evidence

Red, before the script change (`lane-databases.test.ts`):

```
FAIL  reap-worktree.sh > tears down a stack whose database is stopped
  Expected  docker compose -p questlog-t-900 down -v
  Received  docker compose -p questlog-t-900 ps -q
     Tests  1 failed | 23 passed (24)
```

Green: `Tests 24 passed (24)`.

`pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test` all exit 0:

```
lint       Tasks: 9 successful, 9 total
typecheck  Tasks: 9 successful, 9 total
build      Tasks: 4 successful, 4 total
mcp-stdio                 Tests     5 passed (5)
observability-dashboard   Tests    77 passed (77)
observability             Tests    57 passed (57)
web                       Tests   293 passed (293)
server                    Tests   319 passed (319)
mcp                       Tests   219 passed (219)
ci                        Tests  1242 passed (1242)
core                      Tests   839 passed (839)
test       Tasks: 8 successful, 8 total
```

## Exit condition check

- Teardown runs for a stopped stack: "tears down a stack whose database is stopped", with a stand-in `docker`.
- It doesn't run when there is none: "tears nothing down when there is no stack".
- The changed script was run only against test fixtures, never a real Docker stack.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One-flag fix, no surprises.

**Retry log:** 0 retries.

## Anything Alex must decide

- Merge approval: this changes a factory control.
- The stacks left by earlier worktrees are still there; clearing them is out of scope.
- A worktree folder removed by hand makes the script exit as "already reaped" before the teardown, so its stack stays. Not fixed here; it may deserve a ticket.
