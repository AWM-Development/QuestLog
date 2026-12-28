# T-151 — `sourceId`-scoped filter on `query_lore`

**Outcome:** shipped
**Branch:** feat/m-mcp/t-151-sourceid-scoped-query-lore-filter
**Diff:** 9 code and test files, +162/-10, plus the wrap-up files
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-024)

## What shipped

A DM can ask `query_lore` about one source, such as a single book or session upload, by passing its `sourceId`.

## Test evidence

Red, before the implementation:

```
core (search.service.test.ts, context.service.test.ts): Tests  2 failed | 29 passed (31)
mcp  (query-lore.test.ts):                              Tests  2 failed | 2 passed (4)
```

`pnpm build`, `pnpm lint` and `pnpm typecheck` succeeded (`Tasks: 9 successful, 9 total` for lint and typecheck). `pnpm test` exited 0 (`Tasks: 8 successful, 8 total`):

```
@questlog/mcp-stdio               Tests  5 passed (5)
@questlog/ci                      Tests  1428 passed (1428)
@questlog/server                  Tests  359 passed (359)
@questlog/observability           Tests  64 passed (64)
@questlog/observability-dashboard Tests  77 passed (77)
@questlog/web                     Tests  365 passed (365)
@questlog/mcp                     Tests  244 passed (244)
@questlog/core                    Tests  917 passed (917)
```

The new tests, green:

```
 ✓ |core| src/services/search.service.test.ts > searchService > returns only the chosen source's chunks when sourceId is given 75ms
 ✓ |core| src/services/context.service.test.ts > contextService > keywordSearch and assemble keep to one source when sourceId is given 88ms
 ✓ src/tools/query-lore.test.ts > query_lore tool > cites only the chosen source when sourceId is given 58ms
 ✓ src/tools/query-lore.test.ts > query_lore tool > returns no lore for a source from another campaign 50ms
```

## Exit condition check

- Vector leg returns only the chosen source, and both without `sourceId`: `search.service.test.ts`, "returns only the chosen source's chunks".
- Keyword leg, the same: `context.service.test.ts`, "keywordSearch and assemble keep to one source".
- `query_lore` cites only the chosen source, and no lore for another campaign's source: `query-lore.test.ts`.
- `entity.service.test.ts` is unedited and passes.
- No milestone box: `ticketSource` is `issues`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse map was accurate.

**Retry log:** 0 retries.

## Anything Alex must decide

None. A correction made with `chunkIds` and no `sourceId` is missed by a source-limited question until T-782 (#782).
