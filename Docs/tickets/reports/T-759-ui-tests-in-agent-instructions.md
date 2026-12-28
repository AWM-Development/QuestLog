# T-759 — Implementer and reviewer run the UI tests on web PRs

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-759-ui-tests-in-agent-instructions
**Diff:** 5 files, Markdown only (3 instruction files, this report, a changelog fragment)
**Complexity tier:** D
**Strategy-gate flag:** no

## What shipped

The implementer and reviewer instructions now ask for `test:ui` on a UI PR, and `REVIEW.md` blocks a UI PR whose changed behaviour nobody exercised.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build` exited 0 (lint and typecheck came from the turbo cache). `pnpm test` exited 0:

```
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/ui:test:  Test Files  5 passed (5)
@questlog/ui:test:       Tests  44 passed (44)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  360 passed (360)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  66 passed (66)
@questlog/web:test:  Test Files  48 passed (48)
@questlog/web:test:       Tests  321 passed (321)
@questlog/ci:test:  Test Files  36 passed (36)
@questlog/ci:test:       Tests  1428 passed (1428)
@questlog/mcp:test:  Test Files  37 passed (37)
@questlog/mcp:test:       Tests  251 passed (251)
@questlog/core:test:  Test Files  47 passed (47)
@questlog/core:test:       Tests  919 passed (919)
 Tasks:    9 successful, 9 total
```

From the reviewer-steps run:

```
  ✓  16 e2e/sources.e2e.ts:62:1 › production bundle holds no passphrase or access token (4.1s)
  16 passed (47.8s)
  ✓  1 e2e/review-tmp.e2e.ts:5:1 › temporary reviewer check (1.1s)
  1 passed (5.1s)
```

The reviewer's new steps, run once in a cloud session in a detached worktree `tmp/worktrees/review-796`: install, `provision-lane-db.sh`, `test:ui` (`16 passed (47.8s)`), a temporary `e2e/review-tmp.e2e.ts` (`1 passed (5.1s)`), delete it, `reap-worktree.sh review-796` (worktree removed, its databases dropped). A screenshot was opened with Read, from a second `test:ui` run in the ticket's own worktree (`16 passed (47.4s)`). The steps were not run on a local machine with Docker.

After review, the steps in `reviewer.md` were changed and run again as written, at `44276c69`: normally, over a leftover review worktree on an older commit (it was reaped and the right head tested), and over a leftover with an uncommitted file (the run stopped). The copies were opened.

## Exit condition check

```
$ grep -l 'test:ui' .claude/agents/implementer.md .claude/agents/reviewer.md
.claude/agents/implementer.md
.claude/agents/reviewer.md
```

- `REVIEW.md`: the UI-evidence rule is a bullet under "Blocking".
- `git diff --name-only origin/develop...HEAD` lists only `.md` files.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One correction from the orchestrator while working: the CI screenshots count only for the pages the UI tests cover. **Retry log:** 0 retries.

## Anything Alex must decide

- The merge (factory controls).
- `REVIEW.md` names the `ui-screenshots` artifact and the `UI tests (Playwright)` check, which come from T-245. Merge T-245 first, or the line points at a check that doesn't exist yet.
- A UI ticket's `Files in scope` now needs its `*.e2e.ts` file, or the implementer has to stop and ask. `TICKET_SPEC.md` doesn't say so; that is outside this ticket.
