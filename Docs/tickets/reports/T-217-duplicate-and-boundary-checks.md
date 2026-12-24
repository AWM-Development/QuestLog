# T-217 — Duplicate-code and import-boundary checks

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-217-duplicate-and-boundary-checks
**Diff:** see the PR
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

Two new CI checks, for duplicated blocks and forbidden imports, as steps of the `Ticket Guards` job. The scope guard now fails a PR that leaves its ticket's planned files.

## Test evidence

Red, before the code (`npx vitest run` on the guard test files in `packages/ci`): `duplicate-guard.test.ts`, `boundary-guard.test.ts` and `plan-scope.test.ts` failed to load their modules; 11 plan cases in `scope-guard.test.ts` and `knows duplicate` / `knows boundary` in `run-guard.test.ts` failed.

Green:

```
 Test Files  20 passed (20)
      Tests  661 passed (661)

 Tasks:    22 successful, 22 total      (pnpm turbo lint typecheck build --force)
✅ Dead-code guard passed — no new findings (75 in knip-baseline.json).
actionlint ok
```

Only `packages/ci` tests ran: no other package's code changed.

On this branch:

```
✅ Duplicate guard passed — no new duplicated blocks (534 files).
✅ Boundary guard passed — 504 files, no forbidden import.
```

On a scratch commit in a throwaway clone, run through the three scripts:

```
❌ 18 duplicated lines: apps/web/src/probe/copy.ts:1-25 repeats apps/server/scripts/mcp-remote-smoke.ts:39-63
❌ apps/web/src/probe/bad.ts:1 imports "@questlog/server/routers/_app.js": an app must not import another app
❌ packages/core/src/index.ts is outside the Files in scope of Docs/tickets/backlog/T-900-probe.md on the base branch
```

## Exit condition check

- Tests, typecheck, lint: above.
- A new duplicate and a forbidden import each fail: fixture tests in real git repos, and the run above.
- An unchanged old duplicate passes: `duplicate-guard.test.ts`, "passes an old duplicate the PR leaves alone", and this branch's own run over a tree that has old duplicates.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Waited for T-136 (PR 362) to merge. 1 retry: `genuine_bug_caught_by_test` (a number-mismatch case showed the ticket filter sat where no test reached it). After review, 36 new cases failed before the fixes. Usage and cost capture skipped.

## Anything Alex must decide

- A third and fourth import exception are listed besides the `AppRouter` types: `apps/mcp-stdio/src/query-lore.e2e.test.ts` and `packages/core/src/usage-capture/shift-limits.test.ts`. The second arrived with T-205 and imports test settings from `packages/ci`.
- A gate stub (`Docs/tickets/gated/`) filed on a planned ticket's branch is outside its scope unless the plan lists it.
