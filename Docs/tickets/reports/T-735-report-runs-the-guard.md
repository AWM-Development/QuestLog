# T-735 — Reports and the merge script share one approval check

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-735-report-runs-the-guard
**Diff:** `packages/ci/src` plus wrap-up files
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

`packages/ci/src/pr-guard.ts` runs `develop`'s must-approve guard for one PR. The merge script, the morning facts and the shift record all use it. The reports no longer read the "Must-approve list" commit status.

## Test evidence

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
pnpm --filter @questlog/ci test
 ✓ src/morning-facts.test.ts (39 tests)
 ✓ src/pr-readiness.test.ts (47 tests)
 Test Files  35 passed (35)
       Tests  1371 passed (1371)
```

Red, with `pr-readiness.ts`, `morning-facts.ts` and `write-shift-record.ts` as on `develop`: `Tests 58 failed | 103 passed (161)` in their three test files.

Real run of `bash scripts/morning-facts.sh` (16 s), open PRs:

```
waiting:    #738 "T-185: item_templates table and template create/list tools": needs your approval
unfinished: #743 T-735: draft
unfinished: #741 T-681: draft
unknown: []   errors: []
```

No `questlog-guard.*` temp folder or worktree was left.

## Exit condition check

- Tests, typecheck, lint: above.
- Held, not held, couldn't run, whatever the status says: `pr-readiness.test.ts`, "goes by the guard's answer".
- Two PRs with different labels: `pr-guard.test.ts`, "gives each PR the guard's answer for its own labels and head".
- `merge-pr.test.ts` is unedited and passes.
- Record after the deadline: read `shift-limits.ts`. The hook checks the typed command and that `scripts`, `packages/ci/src` and `packages/core/src/usage-capture` are as at shift start, not what the script starts. Not run under a live deadline.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Code and tests were written in one pass, so red was shown afterwards by putting `develop`'s sources back.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (the new `labels` query broke on fixtures with no labels), 1 mechanical_lint_typecheck (formatting run from the wrong folder).

## Anything Alex must decide

Merging: this changes factory controls. One choice goes beyond the plan: a PR the guard can't check also appears under `needsYou.unknown`, so the morning report can't say "Nothing needs you" over it. The merge script's git and guard calls now have time limits (60 s and 2 min); it had none.
