# T-824 — Security findings become private tickets

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-824-private-security-tickets
**Diff:** 36 files
**Complexity tier:** not set on the issue
**Strategy-gate flag:** no

## What shipped

Security findings are filed as issues in the private repo. The picker takes them after any P0, the shift record holds only a count, and the morning report counts the open ones and asks for a release while a merged fix isn't on `main`.

## Test evidence

Red first: 26 tests failed in `packages/ci` and 2 in `packages/core`. After:

```
pnpm lint       Tasks: 10 successful, 10 total
pnpm typecheck  Tasks: 10 successful, 10 total
pnpm build      Tasks: 4 successful, 4 total
ui              Tests 50 passed (50)
mcp-stdio       Tests 7 passed (7)
observability   Tests 66 passed (66)
dashboard       Tests 79 passed (79)
mcp             Tests 263 passed (263)
server          Tests 360 passed (360)
web             Tests 321 passed (321)
core            Tests 978 passed (978)
ci              Tests 2 failed | 1513 passed (1515)
```

One targeted run, pasted:

```
 ✓ src/issues.test.ts > the private security repo > names every ticket S-(number), whatever its title says 134ms
 ✓ src/issues.test.ts > the private security repo > never makes a public issue's title an S- id 156ms
 ✓ src/issues.test.ts > the private security repo > names its blockers there, and a public one by T- 127ms
 Test Files  1 passed (1)
      Tests  3 passed | 20 skipped (23)
```

The two `ci` failures are in `lane-databases.test.ts` ("keeps a pruned worktree's stack that ... uses"), a file this PR doesn't touch. On macOS the script resolves the temp folder to `/private/var/...` and refuses the worktree.

The real picker and morning facts were run once against GitHub: both read the private repo, with 7 open tickets.

## Exit condition check

- Tests failing first for 2 to 6: `pick-tickets.test.ts`, `issues.test.ts`, `write-shift-record.test.ts`, `morning-facts.test.ts`, `start-shift.test.ts`, `budget-guard.test.ts`.
- No committed text or test output names a finding: fixtures use `S-900` and contentless words.
- No rule left that says chat only: `git grep` over the tree, outside closed tickets, reports and plans, finds none.
- Routine size: 112 lines, 9459 bytes (limit 9524).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The draft PR was opened at the end rather than at pickup.

**Retry log:** 3 test-or-check retries: 3 mechanical (a test helper without the issue number, a test that didn't start its shift, and a type annotation).

## Anything Alex must decide

A private ticket's branch is `fix/...`, so the red-check and report guards, which run on `feat/` branches only, don't run on its PR.
