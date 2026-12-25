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
 ✓ src/repo-audit.test.ts > build folders > reports each one and removes nothing without --clean 274ms
 ✓ src/repo-audit.test.ts > build folders > removes only the ignored ones with --clean 263ms
 ✓ src/repo-audit.test.ts > build folders > keeps a folder git does not ignore 336ms
 ✓ src/repo-audit.test.ts > build folders > never follows a symlink out of the repo 282ms
 ✓ src/repo-audit.test.ts > build folders > audits the repo holding the current directory 271ms
 ✓ src/repo-audit.test.ts > build folders > refuses ["--force"] and removes nothing 209ms
 ✓ src/repo-audit.test.ts > build folders > refuses ["--clean","extra"] and removes nothing 195ms
 ✓ src/repo-audit.test.ts > worktrees > calls a squash-merged branch stale and prints how to reap it 276ms
 ✓ src/repo-audit.test.ts > worktrees > calls a branch deleted from the remote stale 299ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a lane that has just started in use 166ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a pushed branch with no commits of its own in use 196ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch never pushed in use 259ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch with work in progress in use 281ms
 ✓ src/repo-audit.test.ts > worktrees > leaves a branch in use when it has commits past its merged PR 371ms
 ✓ src/repo-audit.test.ts > worktrees > says unknown, never stale, when GitHub can't be reached 319ms
 ✓ src/repo-audit.test.ts > worktrees > says unknown when the remote can't be reached 294ms
 ✓ src/repo-audit.test.ts > tracked generated files > keeps cost reports until backfilled and says ingestion is not wired 205ms
 ✓ src/repo-audit.test.ts > tracked generated files > says where ingestion is wired in 200ms
 ✓ src/repo-audit.test.ts > tracked generated files > lists another folder holding more than 50 json files 202ms
 Test Files  1 passed (1)
      Tests  19 passed (19)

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
