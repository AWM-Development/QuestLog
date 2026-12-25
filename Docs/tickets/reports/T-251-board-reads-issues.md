# T-251 — Dashboard board reads issues

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-251-board-reads-issues
**Diff:** 6 source files and `knip-baseline.json`, plus the changelog fragment, note and this report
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

The new cases:

```
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a ready issue in its column 1ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a unlabelled issue in its column 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a in progress issue in its column 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a blocked issue in its column 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a gated issue in its column 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > puts a closed issue in its column 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > builds the whole card from the issue's title, labels and body 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > numbers a ticket after its issue when the title has no T-### 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > collapses line separators in a title 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > returns every card of a listing with more than one page 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > leaves out pull requests and gates 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > gives another login's issue no effect on any card 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > holds a ready issue in backlog while any blocker is open, whoever opened it 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > queues a ready issue whose blockers are all closed 0ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > refuses two status labels on one issue, as the pipeline does 1ms
 ✓ |core| src/services/board.service.test.ts > listBoard with ticketSource issues > throws on an invalid budget.json 0ms
 ✓ |core| src/services/board.service.test.ts > runGh > returns a listing larger than 1 MiB whole 174ms
 Test Files  1 passed (1)
      Tests  34 passed (34)
```

After review was requested, the listing was narrowed to ask GitHub only for the ticket author's issues, and `develop` was merged in. On that tree: `board.service.test.ts` `Tests 35 passed (35)`; the new case failed before the change.

### After the first review

The built server exited at startup: the board imported the config parser from `budget-guard.ts`, whose entry-point check, like `capture-usage.ts`'s, is true inside the bundle. The parser moved to `usage-capture/budget-config.ts`.

`node dist/main.js` against the lane database, before the fix:

```
exited with code 0
--- server output
capture-usage: no stdin payload and no session found via CLAUDE_CODE_SESSION_ID — skipping usage capture
```

After it:

```
still up after 6s
GET /health -> {"status":"ok","commit":"unknown"} HTTP 200
--- server output
Server listening on http://localhost:3917
```

The `ticketSource: "files"` case passes, and fails when the condition is changed to `config === null`:

```
× listBoard with ticketSource issues > reads ticket files when budget.json says files
Tests  1 failed | 35 passed (36)
```

`pnpm dead-code:check --update` removed one baseline entry (`runGh`) and added none.

On the tree with `develop` merged in, `pnpm lint`, `typecheck`, `build` and `test` passed: core 830, server 319, ci 1118, mcp 213, mcp-stdio 5, observability 57, observability-dashboard 77, web 293.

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
