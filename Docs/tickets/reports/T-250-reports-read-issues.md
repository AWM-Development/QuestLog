# T-250 — Morning report and shift record read issues

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-250-reports-read-issues
**Diff:** 9 source and test files under `packages/ci/src/`, plus this report, a changelog entry and a note
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-059)

## What shipped

With `ticketSource` set to `issues`, the morning facts and the shift record read the ticket author's GitHub issues. The setting is still `files`.

## Test evidence

Red, before the code: `Tests 15 failed | 161 passed (176)` over `issues`, `pick-tickets`, `morning-facts` and `write-shift-record` tests.

Green, `packages/ci`:

```
 Test Files  29 passed (29)
      Tests  1134 passed (1134)
```

`pnpm lint` (9 of 9 tasks), `pnpm typecheck` (9 of 9) and `pnpm build` (4 of 4) pass.

## Exit condition check

- All tests green, typecheck and lint clean: above.
- With `files`, existing tests pass unedited: no existing `files`-mode test changed. One `listIssueTickets` expectation gained `createdAt` and `url`, and one picker test helper's type gained an optional `user`.
- With `issues`, a fixture gate issue appears among the strategy docs in rank order: `morning-facts.test.ts`, "takes the strategy docs from open gate issues, in rank order".
- A failed issue read shows a warning and does not report zero: same file, "says it couldn't read them, rather than report none".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. 0 retries beyond one wrong assertion in a new test and a formatting fix.

## Anything Alex must decide

Nothing.
