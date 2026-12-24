# T-218 — REVIEW.md, a slimmer reviewer, and the fix and merge loop

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-218-review-and-merge-loop
**Diff:** 19 files (scripts, `packages/ci`, review docs)
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

The judgment rules and the fix loop are in `REVIEW.md`. The reviewer agent has a merge step, `scripts/merge-pr.sh`, and a post-merge check, `scripts/watch-dev.sh`. Merging stays off.

## Test evidence

```
✓ pnpm turbo lint typecheck build   Tasks: 22 successful, 22 total
✓ pnpm --filter @questlog/ci test   Test Files 15 passed (15), Tests 474 passed (474)
```

Red first: the three new factory-control paths and both new suites failed before the code existed; the two "does not blame the merge" cases failed before `watch-dev.ts` changed.

Real runs, both read-only:

```
merge-pr.ts, PR 357                 Not merged. Human-list guard failed; trialsPassed is not true. exit 1
watch-dev.sh develop tip df916790            unknown: smoke run ended in failure, but it can't be tied to it. exit 4
```

The merge run called the TypeScript entry with a hand-made clean checkout, because `develop` has no `merge-pr.ts` until this merges. `merge-pr.sh` itself is tested against a fixture repo with a stubbed `gh`.

## Exit condition check

- Tests, typecheck, lint: above.
- `REVIEW.md` exists; no rule is in both it and `reviewer.md` (read through by hand).
- Refusals on red CI, a moved commit and a must-approve match: `packages/ci/src/merge-pr.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Interrupted once by a usage limit. Usage and cost capture skipped.

**Retry log:** 1 retry: 1 environment_setup (a fixture test passed the 5s default timeout under load).

## Anything Alex must decide

- Dev needs a deploy or migration: its smoke test fails with "journal has 22 entries, only 21 applied".
- `watch-dev.sh` can't answer "healthy" until `/health` returns the running commit. That is a follow-up ticket.
