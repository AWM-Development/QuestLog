# T-249 — CI guards judge PRs by committed plan files

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-249-guards-read-plan-files
**Diff:** 13 files changed (code, tests, two workflows, two scripts, wrap-up docs)
**Complexity tier:** L
**Strategy-gate flag:** yes (resolved by G-059)

## What shipped

With `ticketSource: issues` on the base branch, the scope, gate and must-approve checks judge a ticket PR by its committed plan and its GitHub issue. With `files` they behave as before. The must-approve job runs only on open PRs.

## Test evidence

Before the implementation, the new tests against the old guards:

```
 Test Files  3 failed (3)
      Tests  26 failed | 216 passed (242)
```

After:

```
 ✓ src/gate-guard.test.ts (31 tests | 17 skipped) 3ms
 ✓ src/scope-guard.test.ts (70 tests | 60 skipped) 1520ms
   ✓ scope-guard CLI with tickets on GitHub > takes the setting and the plan from the base branch  1516ms
      Tests  24 passed | 77 skipped (101)
```

The first two lines are a run filtered to the new cases. The whole package:

```
 Test Files  29 passed (29)
      Tests  1152 passed (1152)
```

`pnpm lint`, `pnpm typecheck` and `pnpm build`: 9, 9 and 4 tasks successful. The gate, scope, report, duplicate, boundary and dead-code guards pass on this branch.

After the review fixes, the new cases against the unchanged guards:

```
      Tests  5 failed | 174 passed (179)
```

Then:

```
 Test Files  29 passed (29)
      Tests  1159 passed (1159)
```

## Exit condition check

- Tests, typecheck, lint: above (`packages/ci`, the only package changed).
- Existing guard tests pass unedited: the test files only gain cases and imports.
- A PR editing its own plan still fails scope: `scope-guard.test.ts`, "fails a PR that edits its own plan to add a file", and the CLI case against a real repo.
- A failed issue lookup fails the check: `gate-guard.test.ts`, "fails when listIssues fails" and "fails when listBlockers fails".
- Author filter: removing it fails two cases in `gate-guard.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Retry log: 0 retries. One formatter fix. One timing test (`answers quickly`) failed once in a full run and passed on the rerun, alone and in the full package.

## Anything Alex must decide

The merge itself: factory controls.
