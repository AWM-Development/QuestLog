# T-1050 — Keep supervised work out of unattended recovery

**Outcome:** implemented, pending review and approval
**Branch:** feat/m-codex-pilot/t-1050-ownership
**Diff:** 5 files changed, +485/-31 before this report
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

The picker reports supervised ownership before ordinary recovery. A ready PR permits independent review while implementation stays with the owner. The executor routine and [night shift guide](../../wiki/Night-shift.md) cover recovery, handoff and release.

## Test evidence

Node 20.19.3, frozen install, isolated Postgres on port 6141. The first picker run lacked the decisions. Later red cases exposed a second branch omitted from overlap checks and ambiguous ticket declarations.

```text
$ pnpm --filter @questlog/ci exec vitest run src/pick-tickets.test.ts
      Tests  19 failed | 118 passed (137)
      Tests  138 passed (138)
$ pnpm --filter @questlog/ci exec vitest run src/pick-tickets.test.ts -t "reserves a mismatched|reserves both claims|cloud fallback"
      Tests  6 failed | 140 skipped (146)
$ pnpm --filter @questlog/ci exec vitest run src/pick-tickets.test.ts -t "declared cloud fallback|ordinary work on"
      Tests  2 failed | 2 passed | 144 skipped (148)
$ pnpm --filter @questlog/ci exec vitest run src/pick-tickets.test.ts -t "reserves a mismatched|reserves both claims|cloud fallback|ordinary work on"
      Tests  9 passed | 139 skipped (148)
$ pnpm --filter @questlog/ci exec vitest run src/pick-tickets.test.ts src/gate-guard.test.ts src/scope-guard.test.ts src/plan-scope.test.ts src/write-shift-record.test.ts
 Test Files  5 passed (5)
      Tests  398 passed (398)
$ pnpm lint
 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
$ pnpm typecheck
 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
$ pnpm build
 Tasks:    3 successful, 3 total
Cached:    3 cached, 3 total
$ pnpm run test --concurrency=2 --continue
@questlog/ui:test:       Tests  50 passed (50)
@questlog/core:test:       Tests  1027 passed (1027)
@questlog/observability:test:       Tests  56 passed (56)
@questlog/mcp:test:       Tests  275 passed (275)
@questlog/server:test:       Tests  369 passed (369)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/web:test:       Tests  333 passed (333)
@questlog/ci:test:  FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that tmp/worktrees/t-900 uses
@questlog/ci:test:  FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that .claude/worktrees/t-900 uses
@questlog/ci:test:  ❯ src/lane-databases.test.ts:474:27
@questlog/ci:test:       Tests  2 failed | 1952 passed (1954)
 Tasks:    7 successful, 8 total
Cached:    7 cached, 8 total
```

The macOS run had 4,069 passes and two failures. Both match [#848](https://github.com/AWM-Development/QuestLog/issues/848), independently reproduced on `develop` at `8ccfd1e3`. The seven unaffected suites were cached. All 53 lane tests passed in [Linux CI on the first reviewed head](https://github.com/AWM-Development/QuestLog/actions/runs/53202307629).

A read-only diagnostic while this PR was a draft produced the following lines.

```text
$ bash scripts/start-shift.sh --dry-run --only T-1050 --only T-1051
recovery  T-1050  PR #1085  hold  supervised draft
recovery  T-1051  PR #1079  review-only  supervised handoff
skip  T-1050  not labelled status:ready
skip  T-1051  not labelled status:ready
```

## Exit condition check

- The CLI fixtures use local Git origins and fake GitHub responses. They cover old branches, drafts with and without notes, red CI, ready handoff, forks, missing evidence, conflicting claims and failed reads. PR prose and CI were simulated. Ownership needs neither extra PR text nor check-run calls.
- Both changed and planned paths block overlapping picks under `--only`. Independent files remain eligible. File-mode recovery, private output, ordinary tickets, gates, blockers and scope checks retain coverage.
- The routine measures 109 lines and 9,505 bytes. No shift ran and no schedule changed. Live recovery, owner release and merge closure remain unexercised.
- Reuse searches covered `recovery`, `M-CODEX-PILOT`, `NOT ELIGIBLE FOR AUTONOMOUS`, `sameLogin` and `ticketInBranch` under `packages/ci/src`. Reused the issue reader, PR metadata, branch matcher, overlap logic and CLI fixture.

## Reviewer verdict

[FAIL on d1eec049](https://github.com/AWM-Development/QuestLog/pull/1085#issuecomment-8291419386). Both findings reproduced in the CLI fixture.

> Blocking — packages/ci/src/pick-tickets.ts:292–300. A conflicting branch ID drops the declared owner's planned files from overlap checking.

The updated picker reserves every claimant's plan, including disputed branches with and without a PR. The competing ticket now waits under `--only`.

> Blocking — packages/ci/src/pick-tickets.ts:216. The early return for an unparsed ID skips the trusted branch declaration.

The picker now checks a trusted declaration even on a cloud branch. The declared `claude/t-30-claim` draft stays held with an unrelated title. An unverifiable ID defers recovery. Ordinary cloud work keeps the original path.

Pending: reviewed on the PR

## Efficiency notes

The real Git fixtures cost most of the picker runtime. The test lane reused its verified databases.

**Retry log:** 1 environment_setup (sandbox denied the tsx pipe, guard suites passed outside it), 1 mechanical_lint_typecheck (made test cleanup return void). The conflict tests were additional red/green checkpoints.

## Anything Alex must decide

The executor routine requires Alex's approval. Hand off PR #1085 at its exact ready head for independent review and leave the implementation claim in place.
