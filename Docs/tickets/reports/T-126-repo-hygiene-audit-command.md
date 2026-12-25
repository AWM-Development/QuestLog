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

Review fixes: the tests for worktree size, a not-ignored file and a nested checkout failed first (`3 failed | 22 passed`). Those for the nested `.git` guard, the open-PR check and the `develop` base filter each fail when that line is removed.

After:

```
 ✓ src/repo-audit.test.ts > build folders > reports each one and removes nothing without --clean 300ms
 ✓ src/repo-audit.test.ts > build folders > removes only the ignored ones with --clean 304ms
 ✓ src/repo-audit.test.ts > build folders > keeps a folder git does not ignore 374ms
 ✓ src/repo-audit.test.ts > build folders > keeps a folder holding a file git does not ignore 367ms
 ✓ src/repo-audit.test.ts > build folders > leaves the folders of a nested checkout alone 377ms
 ✓ src/repo-audit.test.ts > build folders > keeps a folder with a checkout inside it 296ms
 ✓ src/repo-audit.test.ts > build folders > never follows a symlink out of the repo 281ms
 ✓ src/repo-audit.test.ts > build folders > audits the repo holding the current directory 300ms
 ✓ src/repo-audit.test.ts > build folders > refuses ["--force"] and removes nothing 184ms
 ✓ src/repo-audit.test.ts > build folders > refuses ["--clean","extra"] and removes nothing 181ms
 ✓ src/repo-audit.test.ts > worktrees > calls a squash-merged branch stale and prints how to reap it 304ms
 ✓ src/repo-audit.test.ts > worktrees > reports the disk usage of each worktree 416ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch in use while it has an open PR 303ms
 ✓ src/repo-audit.test.ts > worktrees > does not count a PR merged into another branch 288ms
 ✓ src/repo-audit.test.ts > worktrees > calls a branch deleted from the remote stale 297ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a lane that has just started in use 169ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a pushed branch with no commits of its own in use 199ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch never pushed in use 279ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch with work in progress in use 310ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch in use when it has commits past its merged PR 399ms
 ✓ src/repo-audit.test.ts > worktrees > says unknown, never stale, when GitHub can't be reached 315ms
 ✓ src/repo-audit.test.ts > worktrees > says unknown when the remote can't be reached 304ms
 ✓ src/repo-audit.test.ts > tracked generated files > keeps cost reports until backfilled and says ingestion is not wired 238ms
 ✓ src/repo-audit.test.ts > tracked generated files > says where ingestion is wired in 276ms
 ✓ src/repo-audit.test.ts > tracked generated files > lists another folder holding more than 50 json files 230ms
 Test Files  1 passed (1)
      Tests  25 passed (25)

@questlog/ci             Test Files  28 passed (28)   Tests  1103 passed (1103)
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
