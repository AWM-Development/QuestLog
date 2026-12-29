# T-684 — Code health section in the morning report

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-684-code-health-in-morning-report
**Diff:** `packages/ci` (parser, fact, tests), the audit command, the morning report routine and the mandate, plus wrap-up files
**Complexity tier:** as labelled on the issue
**Strategy-gate flag:** yes (decided in G-679)

## What shipped

`/quality-audit` reports start with a machine part. `morning-facts` reads the newest one in its window into a `codeHealth` fact, and the morning report shows it in a "Code health" section after Shipped.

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
      Tests  1455 passed (1455)
```

The two files this ticket touches:

```
 ✓ src/audit-record.test.ts (14 tests) 10ms
 ✓ src/morning-facts.test.ts (52 tests) 294ms
 Test Files  2 passed (2)
      Tests  66 passed (66)
```

## Exit condition check

- Facts after an audit hold the figures: "gives the figures of an audit in the window" (`morning-facts.test.ts`).
- No audit since the last report: "is null with no audit in the window and none due".
- Unreadable or missing audit: the "says unknown" cases.
- Command and parser agree: "parses the example in quality-audit.md" (`audit-record.test.ts`).

Not exercised: a real audit writing the machine part, and a morning email built from it.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed within the plan. **Retry log:** 1 retry: 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

None. The paths are on the must-approve list, so the merge needs his approval.
