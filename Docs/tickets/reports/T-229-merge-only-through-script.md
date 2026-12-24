# T-229 — Agents merge only through the merge script

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-229-merge-only-through-script
**Diff:** see the PR
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A PreToolUse hook refuses agent tool calls that merge a PR, or push to `develop` or `main`, outside `scripts/merge-pr.sh`. Both deny hooks now share the code that blanks commit messages, PR text and heredocs written to files. A session started with `QUESTLOG_ALLOW_MERGE=1` is not restricted.

## Test evidence

Red first: with the test written and no hook, `Tests  139 failed | 1 passed (140)`.

```
$ pnpm lint && pnpm typecheck && pnpm build

 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
  Time:    542ms 


 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
  Time:    1.297s 


 Tasks:    4 successful, 4 total
Cached:    4 cached, 4 total
  Time:    179ms >>> FULL TURBO

$ vitest run deny-
 ✓ src/deny-approval-label.test.ts (54 tests) 4392ms
 ✓ src/deny-direct-merge.test.ts (212 tests) 21044ms
 Test Files  2 passed (2)
      Tests  266 passed (266)
$ pnpm --filter @questlog/ci test
 Test Files  24 passed (24)
      Tests  950 passed (950)
   Duration  106.65s (transform 557ms, setup 134ms, collect 4.40s, tests 686.54s, environment 2ms, prepare 1.34s)
```

Other packages' tests were not run: no file they read changed, and the ticket needs no database.

## Exit condition check

- Tests, typecheck, lint: above.
- Each refused form (gh, REST, GraphQL, git push, GitHub tools) and each allowed one, the script included, is piped into the hook in `packages/ci/src/deny-direct-merge.test.ts`.
- Speed, median on a loaded laptop: 44 ms when the call mentions nothing relevant, 92 ms when node has to read it. The existing approval-label hook measured 42 ms and 104 ms in the same run.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The check splits the command into words instead of matching the flattened text, so that searching for or quoting a refused command still goes through.

**Retry log:** 1 retry: 1 `genuine_bug_caught_by_test` (here-strings were read wrongly). Usage and cost capture skipped.

## Anything Alex must decide

- Speed is about twice the 50 ms target when node runs.
- Beyond the ticket's list, the hook also refuses contents-API and GitHub file-tool writes to `develop` or `main`, and the `updateRef`, `deleteRef` and `createCommitOnBranch` mutations.
- Where the directory can't be read, a bare push, or a `HEAD` push without `-u`, is refused. Naming the branch works.
- `gh repo sync` with no destination is allowed: it changes only the local repo.
