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

The new cases, and the totals of the four files they are in:

```
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records an open status:blocked issue as blocked, not a blocked file 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > accepts an issue's id in --filed, and not a gate's or a file's 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > names the report's new tickets from the issues opened in the shift 4ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > names them with --title too, and keeps the plans title to the plans 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records unknown, and still writes, when the issues can't be read 3ms
 ✓ src/write-shift-record.test.ts > the merge ledger > records a branch whose ticket id is an issue number 52ms
 ✓ src/issues.test.ts > listIssueTickets > names another login's blocker by its number, when given an author 160ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > takes the strategy docs from open gate issues, in rank order 1ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > counts the self-filed bugs among the tickets opened since then 0ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > reads the issues once 1ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > says it couldn't read them, rather than report none 0ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > reads the files where tickets are files 0ms
 ✓ src/morning-facts.test.ts > the real dependencies, with ticketSource issues > passes on nothing from another login's issues 1632ms
 ✓ src/issues.test.ts > ownIssuesAt > is null where tickets are files 613ms
 ✓ src/issues.test.ts > ownIssuesAt > returns the ticket author's issues only, each title on one line 743ms
 ✓ src/pick-tickets.test.ts > the CLI > with ticketSource issues > names another login's blocker by its number 1309ms
 Test Files  4 passed (4)
      Tests  176 passed (176)
```

After review, with develop merged in, red first:

```
   × write-shift-record, with ticketSource issues > records no ticket as certain when the issues can't be read, without --filed 9ms
   × write-shift-record, with ticketSource issues > records no ticket as certain when the issues can't be read, with --filed 3ms
   × write-shift-record, the real dependencies > reads only the ticket author's issues 425ms
   × write-shift-record, the real dependencies > stays with the files when develop's budget.json can't be read 2ms
   × gatherFacts, with ticketSource issues > says blocked tickets are unknown when a record does 4ms
 Test Files  2 failed (2)
      Tests  5 failed | 81 passed (86)
```

Then green, `packages/ci`:

```
 Test Files  29 passed (29)
      Tests  1140 passed (1140)
```

The fixes go in a follow-up PR (`feat/m-autopilot/t-250-unread-issues`), since #409 merged first. On develop with #404, #405 and #406:

```
 Test Files  30 passed (30)
      Tests  1230 passed (1230)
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
