# T-827 — The must-approve list holds only what can really hurt (with T-799)

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-827-short-must-approve-list
**Diff:** 8 files changed
**Complexity tier:** not stated in the ticket
**Strategy-gate flag:** no

## What shipped

Alex is asked to approve only PRs that can lose data, open access, break an MCP tool or change the rules for merging. `Docs/tickets/QUALITY_ROUTINE.md` is now on the list (T-799). The new-script and `knip.jsonc` exceptions, the dead-code baseline rule, the general `package.json` scripts rule and the two plan rules are gone.

## Test evidence

Red, with the new tests and the old guard:

```
 Test Files  1 failed (1)
      Tests  38 failed | 153 passed (191)
```

Green:

```
 ✓ src/dead-code-guard.test.ts (23 tests) 9ms
 ✓ src/human-list-guard.test.ts (191 tests) 31435ms
 Test Files  2 passed (2)
      Tests  214 passed (214)
```

`pnpm turbo lint typecheck build`:

```
 Tasks:    24 successful, 24 total
```

`pnpm turbo test --force`, then `core` on its own because turbo stopped after the `ci` failure:

```
@questlog/ui          Tests  50 passed (50)
@questlog/mcp-stdio   Tests  7 passed (7)
@questlog/observability-dashboard  Tests  79 passed (79)
@questlog/web         Tests  321 passed (321)
@questlog/server      Tests  360 passed (360)
@questlog/observability  Tests  66 passed (66)
@questlog/mcp         Tests  263 passed (263)
@questlog/ci          Tests  2 failed | 1476 passed (1478)
@questlog/core        Tests  971 passed (971)
```

The two failures are `lane-databases.test.ts` > "keeps a pruned worktree's stack that … uses" (T-690). The test makes `t-900` beside a pruned `T-900`, which a case-insensitive disk (macOS) treats as one folder, so `reap-worktree.sh` refuses it. This diff touches neither file.

## Exit condition check

- Tests for each kind held and released: `human-list-guard.test.ts`, "factory controls rule" and "package.json scripts". The migration, auth and MCP tests are unedited.
- A file held only because it is imported: "the code the merge and approval guards load" walks from `human-list-guard.ts` and `merge-pr.ts`.
- A branch naming no ticket: "a branch that names no ticket" runs the CLI.
- Share held, from running the new guard on each ticket PR merged into `develop`, with the merge commit's parent as the base:

| Merged since | PRs | Held | Share |
| --- | --- | --- | --- |
| 2026-12-25 | 70 | 21 | 30% |
| 2026-12-28 | 20 | 5 | 25% |

Both are over one in five. The factory-controls rule holds the most: 17 of the 21, 16 of them for that rule alone. Auth holds 4 and breaking MCP 1. Within factory controls, counting a PR once per group it touches:

| Group | PRs touching it | PRs held by it alone |
| --- | --- | --- |
| Mandate, routines, `REVIEW.md`, reviewer agent | 8 | 5 |
| Shift budget | 6 | 3 |
| Guard and merge scripts | 6 | 1 |
| Workflows | 4 | 1 |
| Contract tests | 1 | 0 |

The list was not trimmed to reach the target.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Tracing what merging and approval run took most of the reading. The full test run was slow and `turbo` stopped at the first failing package, so `core` needed a second run.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (the import walk and one script name in the new tests did not match the shorter list).

## Anything Alex must decide

- The share held is over one in five. Narrowing further means releasing something the ticket says to keep.
- A question about what the list covers went to the orchestrator. The PR stays a draft until it is answered.
- After the merge, T-790 is to be closed as not planned.
