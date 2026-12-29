# T-684 — Code health section in the morning report

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-684-code-health-in-morning-report
**Diff:** `packages/ci` (parser, fact, tests), the audit command, the morning report routine and the mandate, plus wrap-up files
**Complexity tier:** as labelled on the issue
**Strategy-gate flag:** yes (decided in G-679)

## What shipped

`/quality-audit` reports start with a machine part. `morning-facts` reads the one that landed on `develop` last inside its window into a `codeHealth` fact, and the morning report shows it in a "Code health" section after Shipped.

## Test evidence

Red, before the code:

```
 Test Files  2 failed (2)
      Tests  13 failed | 39 passed (52)
```

Green:

```
pnpm lint       Tasks: 10 successful, 10 total
pnpm typecheck  Tasks: 10 successful, 10 total
pnpm build      Tasks: 4 successful, 4 total
pnpm --filter @questlog/ci test
 Test Files  37 passed (37)
      Tests  1458 passed (1458)
```

The two files this ticket touches:

```
 ✓ src/audit-record.test.ts (14 tests) 18ms
 ✓ src/morning-facts.test.ts (55 tests) 790ms
   ✓ the real developFiles and addedReports > lists the reports that landed since then, the last first  323ms
 Test Files  2 passed (2)
      Tests  69 passed (69)
```

After review, the orchestrator replaced the plan's `finishedAt` rule: an audit counts when its report landed on `develop` inside the window. The new tests failed first (5 failed, 50 passed), and the "landed last" test fails with the sort removed (1 failed, 54 passed).

## Exit condition check

- Facts after an audit hold the figures: "gives the figures of an audit in the window" (`morning-facts.test.ts`).
- No audit since the last report: "is null with no audit in the window and none due" and "is null when Sunday's report landed before the window opened".
- Unreadable or missing audit: the "says unknown" cases.
- Command and parser agree: "parses the example in quality-audit.md" (`audit-record.test.ts`).

Not exercised: a real audit writing the machine part, and a morning email built from it.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One review round. **Retry log:** 2 retries: 2 mechanical_lint_typecheck (formatting; a required dependency broke a test file outside the plan).

## Anything Alex must decide

None. The paths are on the must-approve list, so the merge needs his approval.
