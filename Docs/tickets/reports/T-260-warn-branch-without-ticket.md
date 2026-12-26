# T-260 — CI warns when a feature branch names no ticket

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-260-warn-branch-without-ticket
**Diff:** 2 code files in `packages/ci/src`, plus this report and a changelog fragment
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

The scope guard warns when a `feat/` branch carries no ticket number. In GitHub Actions the warning is a `::warning::` annotation with the branch name escaped. The check's result does not change.

## Test evidence

Before the change, `vitest run src/scope-guard.test.ts`: `Tests  4 failed | 78 passed (82)`.

After:

```
 ✓ src/scope-guard.test.ts (82 tests) 1147ms
   ✓ scope-guard CLI on a branch with no ticket number > annotates the PR on GitHub, escaping the branch name  335ms
   ✓ scope-guard CLI on a branch with no ticket number > prints a plain warning outside GitHub  319ms
 Test Files  1 passed (1)
      Tests  82 passed (82)
pnpm --filter @questlog/ci test
 Test Files  32 passed (32)
      Tests  1299 passed (1299)
pnpm lint        Tasks: 9 successful, 9 total
pnpm typecheck   Tasks: 9 successful, 9 total
pnpm build       Tasks: 4 successful, 4 total
```

The other packages' suites are left to CI.

## Exit condition check

- A `feat/` branch with no number passes with one warning: unit test for `files` and `issues`; the annotation is checked through the CLI.
- A `feat/` branch with a number, and `chore/`, `tickets/` and `gates/` branches, give none: unit tests for both sources.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed within the two planned files.

**Retry log:** 0 retries.

## Anything Alex must decide

Alex approves the merge (factory controls, `packages/ci/`). The annotation shows only once this is on `develop`, since CI runs the base branch's copy of the guard.
