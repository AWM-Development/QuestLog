# T-827 — The must-approve list holds only what can really hurt (with T-799)

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-827-short-must-approve-list
**Diff:** 8 files changed
**Complexity tier:** not stated in the ticket
**Strategy-gate flag:** no

## What shipped

Alex is asked to approve only PRs that can lose data, open access, break an MCP tool or change the rules for merging. The list also holds the settings the merge and approval steps load, every workflow and action, the agent definitions other than the implementer's, and `packages/ci/package.json`. `Docs/tickets/QUALITY_ROUTINE.md` is now on the list (T-799). The new-script and `knip.jsonc` exceptions, the dead-code baseline rule, the general `package.json` scripts rule and the two plan rules are gone.

## Test evidence

Red, with the new tests and the old guard:

```
 Test Files  1 failed (1)
      Tests  38 failed | 153 passed (191)
```

Red again, with the tests for the settings the merge and approval steps load:

```
 Test Files  1 failed (1)
      Tests  20 failed | 194 passed (214)
```

Red again, with the tests for the last additions:

```
 Test Files  1 failed (1)
      Tests  65 failed | 218 passed (283)
```

Green (the two guard test files, 306 tests):

```
 ✓ src/human-list-guard.test.ts (283 tests) 40358ms
 ✓ src/dead-code-guard.test.ts (23 tests) 9ms
```

`pnpm turbo lint typecheck build`:

```
 Tasks:    24 successful, 24 total
```

`pnpm --filter @questlog/ci test`:

```
 Test Files  1 failed | 36 passed (37)
      Tests  2 failed | 1568 passed (1570)
```

The two failures are `lane-databases.test.ts` > "keeps a pruned worktree's stack that … uses" (T-690). The test makes `t-900` beside a pruned `T-900`, which a case-insensitive disk (macOS) treats as one folder, so `reap-worktree.sh` refuses it. This diff touches neither file. The other packages ran before the last two rounds of changes, which touch none of their files: `ui` 50, `mcp-stdio` 7, `observability-dashboard` 79, `web` 321, `server` 360, `observability` 66, `mcp` 263 and `core` 971 passed.

## Exit condition check

- Tests for each kind held and released: `human-list-guard.test.ts`, "factory controls rule" and "package.json scripts". The migration, auth and MCP tests are unedited.
- A file held only because it is imported: "the code the merge and approval guards load" walks from `human-list-guard.ts` and `merge-pr.ts`.
- Settings the merge and approval steps load: on pnpm 9.15.5, a scratch workspace read a root `.pnpmfile.cjs`, `.npmrc`, `pnpm-workspace.yaml`, the `pnpm` and `packageManager` fields, and `package.yaml` and `package.json5` manifests. Not tried: the same files in a nested folder, `.pnpmfile.mjs`, and Claude Code's nested settings.
- Each held path, added, modified, deleted, renamed and written otherwise, was run through the CLI in a throwaway repository, as were manifests, the implementer agent, the contract snapshot and server wiring.
- A branch naming no ticket: "a branch that names no ticket" runs the CLI.
- Share held, from running the new guard on each ticket PR merged into `develop`, with the merge commit's parent as the base:

| Merged since | PRs | Held | Share |
| --- | --- | --- | --- |
| 2026-12-25 | 70 | 23 | 33% |
| 2026-12-28 | 20 | 6 | 30% |

Both are over one in five. The factory-controls rule holds the most: 19 of the 23, 18 of them for that rule alone. Auth holds 4 and breaking MCP 1. Within factory controls, counting a PR once per group it touches:

| Group | PRs touching it | PRs held by it alone |
| --- | --- | --- |
| Mandate, routines, `REVIEW.md`, agents | 8 | 5 |
| Shift budget | 6 | 3 |
| Guard and merge scripts | 6 | 1 |
| Workflows and actions | 6 | 3 |
| Contract tests | 1 | 0 |

The list was not trimmed to reach the target.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Tracing what merging and approval run took most of the reading. The full test run was slow and `turbo` stopped at the first failing package, so `core` needed a second run.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (the import walk and one script name in the new tests did not match the shorter list). The list was then extended twice on the orchestrator's instruction.

## Anything Alex must decide

- The share held is over one in five. Narrowing further means releasing something the ticket says to keep.
- After the merge, T-790 is to be closed as not planned.
