# T-801 — Loose ends in the review worktree

**Outcome:** shipped
**Branch:** chore/m-autopilot/t-801-review-worktree
**Diff:** 4 files
**Complexity tier:** none named in the ticket
**Strategy-gate flag:** no

## What shipped

A reviewer's worktree can be prepared again after a failure while its agent files are being set, shows only this review's screenshots, and the reviewer reads a PR's agent files with `git show`. The reviewer checks the worktree's agent files match develop's.

## Test evidence

`pnpm lint && pnpm typecheck && pnpm build`:

```
lint:      Tasks: 10 successful, 10 total
typecheck: Tasks: 10 successful, 10 total
build:     Tasks:  4 successful, 4 total
```

The test files that read the wiki or the agent files (`human-list-guard`, `write-obligation`, `publish-wiki`):

```
Test Files  3 passed (3)
     Tests  312 passed (312)
```

The full `pnpm test` was not run here: only two Markdown instruction and wiki files change. CI runs it.

The block changed after the runs below. The changed block was then run with zsh and bash in a throwaway clone, with stubs for pnpm and the database: an ordinary head passes, and a failing test run keeps its exit code. The UI suite was not run again.

The block is extracted from `reviewer.md`, placeholders filled in, and run with `zsh` from the primary checkout.

A commit that fails inside the block (`GIT_AUTHOR_NAME=`), `develop`'s block first:

```
HEAD is now at a5b120f6 fix: T-801 loose ends in the review worktree
fatal: empty ident name (for <redacted>) not allowed
exit=128
 D .claude/agents/implementer.md
 D .claude/agents/orchestrator.md
MD .claude/agents/reviewer.md
--- next run:
reap-worktree: '.../tmp/worktrees/review-990803' has uncommitted changes — refusing (pass --force to override)
exit=1
```

The new block:

```
HEAD is now at a5b120f6 fix: T-801 loose ends in the review worktree
fatal: empty ident name (for <redacted>) not allowed
exit=1
status:[] HEAD=a5b120f638dc4a52b1c0b14458ce2d036123fd66
```

The next run on the same number, an ordinary one:

```
reap-worktree: removed '.../tmp/worktrees/review-990801'
HEAD is now at a5b120f6 fix: T-801 loose ends in the review worktree
Done in 3.5s
agent files match develop's
  16 passed (34.1s)
agent files match develop's
.../review-990801/campaigns-1280.png
   (18 copies listed)
exit=0
```

A wrong SHA with `old.png` in the scratchpad folder. `develop`'s block:

```
fatal: invalid reference: deadbeefdeadbeefdeadbeefdeadbeefdeadbeef
exit=128
old.png
```

The new block:

```
old.png                       <- before
fatal: invalid reference: deadbeefdeadbeefdeadbeefdeadbeefdeadbeef
exit=128
ls: .../review-990802: No such file or directory
```

A failed test run (a local commit adding one failing UI test):

```
  ✘   1 e2e/zz-fails.e2e.ts:3:1 › fails on purpose (4ms)
  1 failed
  16 passed (34.1s)
agent files match develop's
.../review-990805/campaigns-1280.png
   (18 copies listed)
exit=1
```

The script form (`cd`, the `agent_files_match` definition, then the `{ … }` block with `exec playwright test sign-in`):

```
  6 passed (32.1s)
agent files match develop's
   (9 copies listed)
exit=0
```

## Exit condition check

- Lint and typecheck: clean. Tests: as above, the rest on CI.
- A commit that fails inside the block, then a normal next run: shown above.
- A wrong SHA with an old file in the scratchpad folder: the folder is gone, shown above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Docker had no network address pool left for a new stack, so the test databases ran on the default bridge through a `COMPOSE_FILE` override kept outside the repo. No network was removed.

**Retry log:** 0 retries.

## Anything Alex must decide

This changes `reviewer.md`, so Alex merges it.
