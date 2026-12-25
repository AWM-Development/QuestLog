# T-126 — Repo hygiene audit command

**Outcome:** shipped
**Branch:** feat/m-efficiency/t-126-repo-hygiene-audit-command
**Diff:** `scripts/repo-audit.sh`, its test, `/repo-audit`, one row in `COMMANDS.md`, wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`/repo-audit` reports build folders, finished worktrees and tracked generated files. `--clean` deletes ignored `.turbo/` and `dist/` folders and nothing else.

## Test evidence

Before the script existed: `Tests  17 failed | 2 passed (19)` (the two passing were the refused-argument cases, which a missing script also satisfies).

After:

```
src/repo-audit.test.ts   Test Files  1 passed (1)   Tests  19 passed (19)
@questlog/ci             Test Files  28 passed (28)   Tests  1097 passed (1097)
pnpm lint                Tasks: 9 successful, 9 total
pnpm typecheck           Tasks: 9 successful, 9 total
pnpm build               Tasks: 4 successful, 4 total
```

Only `packages/ci` holds affected tests; the other packages' suites were not run.

## Exit condition check

- Real report, without `--clean`, on the primary checkout: it lists `.turbo/`, every worktree under `tmp/worktrees/` (none stale at the time) and `Docs/tickets/cost-reports/` tagged `keep-until-backfilled`.
- `--clean` on a fixture repo: `repo-audit.test.ts` asserts ignored folders go, and tracked files, a `dist/` with a tracked file, a folder git does not ignore and symlink targets stay.
- A stale worktree does not exist in the real repo today, so that path is verified on the fixture only, with a stubbed `gh`.
- Not verified on macOS.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. 0 retries in the Step 4 sense; two test expectations were corrected after the first green run (tracked-file check order, and a merged PR being enough with the remote down).

## Anything Alex must decide

- Live ingestion, which T-095 wired into the executor routine, is no longer called by anything in the pipeline. The audit says so. Cost reports are still written and do not reach the store; whether to wire it back in is a follow-up.
