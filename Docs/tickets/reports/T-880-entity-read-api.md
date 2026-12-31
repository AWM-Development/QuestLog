# T-880 — The website can read entities

**Outcome:** shipped
**Branch:** feat/web-w2/t-880-entity-read-api
**Diff:** 8 files changed (see the PR)
**Complexity tier:** not stated in the ticket
**Strategy-gate flag:** no

## What shipped

The API can list and open a campaign's entities (`entity.list`, `getById`, `getByName`) and list the sessions an entity appeared in (`entity.sessions`). `get_entity` and the router put an entity together with the same `entityDetailService`.

## Test evidence

Red first: before the code, 15 of the new router tests failed and the service test file could not load its module.

```
pnpm lint       Tasks: 10 successful, 10 total
pnpm typecheck  Tasks: 10 successful, 10 total
pnpm build      Tasks: 4 successful, 4 total
pnpm test       Tasks: 9 successful, 9 total
  ui 50, mcp-stdio 7, observability-dashboard 79, observability 65,
  server 399, web 330, ci 1866, mcp 275, core 1029 (all passed)
```

The new tests, from a verbose run of the two files:

```
 ✓ src/routers/entity.test.ts > entity router > parity with the MCP tools > getById and getByName answer as get_entity does, but for statBlock 61ms
 ✓ src/routers/entity.test.ts > entity router > parity with the MCP tools > list returns the same rows as list_entities 18ms
      Tests  25 passed (25)
 ✓ |core| src/services/entity-detail.service.test.ts > entityDetailService > listSessions > returns confirmed sessions newest first, without content 26ms
 ✓ |core| src/services/entity-detail.service.test.ts > entityDetailService > listSessions > gives one row for a session linked twice and none for an ambiguous link 14ms
      Tests  5 passed (5)
```

## Exit condition check

- Tests, typecheck, lint: above.
- Router tests for found, not found, archived and another campaign: `apps/server/src/routers/entity.test.ts`, one block per call.
- Web and `get_entity` agreement, and `list` against `list_entities`: "parity with the MCP tools" in the same file.
- Newest first without unconfirmed links: `packages/core/src/services/entity-detail.service.test.ts`.
- Contract snapshot: unchanged, and the `mcp` suite passes.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was complete and nothing outside it was needed.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (the parity test's monster had no campaign stat block template, so it had no `statBlock` to take off; the test setup was fixed).

## Anything Alex must decide

None
