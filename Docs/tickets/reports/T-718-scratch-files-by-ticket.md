# T-718 — Agents overwrite each other's scratch files

**Outcome:** shipped
**Branch:** chore/m-autopilot/t-718-scratch-files-by-ticket
**Diff:** 2 files changed, +2/-0 lines (plus the changelog fragment and this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

The implementer and reviewer agent definitions each gained one rule: scratch files are named after their ticket or PR (`T-###-body.md`, `review-<n>-verdict.md`), and a PR body is read back after it is set.

## Test evidence

No test to write (plan: docs-only agent definitions). The plan's check, `pnpm --filter @questlog/ci test`, ran unedited:

```
 Test Files  41 passed (41)
      Tests  1922 passed (1922)
```

Rule lines:

```
.claude/agents/implementer.md:27: - Agents in a shift share one scratch folder: name every scratch file after your ticket (`T-###-body.md`, never `body.md`). ...
.claude/agents/reviewer.md:96: Agents in a shift share one scratch folder: name every scratch file after the PR (`review-<n>-verdict.md`, never `body.md`). ...
```

## Exit condition check

- All tests green: `@questlog/ci` suite, 1922/1922 (above).
- Typecheck and lint: run by the guards in the PR (see PR body).
- Both agent files state the rule, one line each: grep output above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Short run. The plan named the exact text and placement, so no search or mid-ticket context was needed. The pick-up commit picked up the two edits (staged before the empty commit), so it carries the change rather than being empty.

**Retry log:** 0 retries

## Anything Alex must decide

- The reviewer definition is on the must-approve list, so Alex merges this PR (plan risk note).
