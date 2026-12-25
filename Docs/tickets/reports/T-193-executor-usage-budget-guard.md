# T-193 — Executor usage budget guard

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-193-executor-usage-budget-guard
**Diff:** budget guard module, shift file shape, usage-capture fixes, `budget.json`, routine and docs
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

`pnpm --filter @questlog/core budget-check` says whether a shift may start or continue, from the mode caps in `Docs/tickets/budget.json`, counting the orchestrator's and every subagent's spend since the shift started.

## Test evidence

```
pnpm lint       9 successful, 9 total
pnpm typecheck  9 successful, 9 total
pnpm build      4 successful, 4 total
core            Test Files 37 passed (37)   Tests 437 passed (437)
observability   Test Files 11 passed (11)   Tests 54 passed (54)

$ pnpm --filter @questlog/core budget-check
BUDGET_OK 0.00/15 USD, 0/4 tickets, mode trial    (0.45s)
```

```
$ pnpm exec vitest run usage-capture
 ✓ |core| src/usage-capture/pricing.test.ts (7 tests) 2ms
 ✓ |core| src/usage-capture/artifact.test.ts (3 tests) 2ms
 ✓ |core| src/usage-capture/usage-summary.test.ts (11 tests) 3ms
 ✓ |core| src/usage-capture/runner-adapter.test.ts (3 tests) 3ms
 ✓ |core| src/usage-capture/capture-usage.test.ts (11 tests) 13ms
 ✓ |core| src/usage-capture/budget-guard.test.ts (40 tests) 89ms
 Test Files  6 passed (6)
      Tests  75 passed (75)
```

Red first: the two new assertions on existing files failed (`expected 14 to be 7`; missing `listSubagentTranscripts`) and `budget-guard.test.ts` could not import its module.

A second round added per-model rates. Its new tests failed first (19 failed, 44 passed).

Review fixes (zoned and past start time, calling session, spend cap with an unpriced model, `.claude/worktrees`): 6 new tests failed first (6 failed, 69 passed).

Against a real local session through a temporary shift file (0.7s):

```
BUDGET_EXHAUSTED: spent 30.42 of 15 USD
```

## Exit condition check

- Under cap, over cap naming spend and cap, ticket cap alone, ignored artifacts: `budget-guard.test.ts`.
- One orchestrator and two subagent transcripts, and both sides of the holiday cutoff: same file.
- CLI entry function, exit code and printed line: `runBudgetCheckCli` tests.
- Real `cost-reports/` run: pasted above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture was skipped for this ticket. Item 2's `dailyUsdCap` shape is replaced by items 5 and 6.

**Retry log:** 2 retries: 1 environment_setup (`tsx` was not installed in `packages/core`; now a devDependency), 1 mechanical_lint_typecheck (missing vitest import, then a test literal missing `costUsd`).

## Anything Alex must decide

- The caps in `budget.json` are the mandate's starting guesses, to be calibrated after the trial shifts.
- Prices are for standard-speed, global requests. Fast mode, US-only inference and web search charges are not counted.
- Only Opus 5.6, Sonnet 5.6, Sonnet 5 and Haiku 5.5 have rates. A shift that used another model is stopped.
- The shifts-per-day and spacing checks see only artifacts with a `shift_id` in the current checkout. The current nightly executor runs without a shift file, so no daily cap applies to it.
