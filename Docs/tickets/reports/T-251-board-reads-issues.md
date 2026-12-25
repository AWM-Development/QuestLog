# T-251 — Dashboard board reads issues

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-251-board-reads-issues
**Diff:** 4 source files, plus the changelog fragment, note and this report
**Complexity tier:** M
**Strategy-gate flag:** yes (resolved: G-059)

## What shipped

With `ticketSource` set to `issues`, `board.list` builds its cards from `ticketAuthor`'s GitHub issues. With `files`, it behaves as before.

## Test evidence

Red, before the implementation, `board.service.test.ts`: the 17 new tests failed and the 17 existing ones passed. Green: `Tests 34 passed (34)`. With the author filter removed: `1 failed | 33 passed` (`gives another login's issue no effect on any card`).

`pnpm lint`: 9 of 9 tasks. `pnpm typecheck`: 9 of 9. `pnpm build`: 4 of 4. `pnpm test`: 8 of 8 tasks.

```
core 828 passed, server 319, ci 1090, mcp 213, mcp-stdio 5, observability 57, observability-dashboard 77, web 293
```

## Exit condition check

- Existing board tests pass unedited: only new cases and imports were added to the test file.
- Queued, backlog, in-progress, blocked, gated and done land in their columns: `puts a %s issue in its column`.
- More than one page returns every card: `returns every card of a listing with more than one page`.

A read-only run against the real repository in `issues` mode returned no cards, as expected: it has no ticket issues yet. So the real `blocked_by` response has only been exercised through the fake.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was complete; no extra files were needed. 0 retries (one formatter fix).

## Anything Alex must decide

None.
