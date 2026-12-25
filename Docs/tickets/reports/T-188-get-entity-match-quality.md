# T-188 — `get_entity` name lookup reports match quality

**Outcome:** shipped
**Branch:** feat/m-bug/t-188-get-entity-match-quality
**Diff:** code and tests in the PR's file list
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A `get_entity` name lookup returns `match: { type, score, query }`, and takes `exact: true` to refuse a fuzzy match. `entityService.getByName` behaves as before, except that an exact name now wins over a different name with the same trigram set.

## Test evidence

Red, before the code: the 7 new service tests failed with `entityService.getByNameWithMatch is not a function`; 4 of the new tool tests failed (fuzzy flag, `exact: true`, exact score, `exact` with `entityId`). The tool tests for exact-wins and no `match` on id lookups already passed and guard behavior.

Green: `pnpm build` 4/4, `pnpm lint` and `pnpm typecheck` 9/9 tasks, `pnpm test` 8/8 tasks:

```
observability            57 passed
observability-dashboard  77 passed
web                     293 passed
mcp-stdio                 5 passed
server                  319 passed
mcp                     213 passed
ci                     1090 passed
core                    811 passed
```

The new tests alone:

```
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > reports an exact match with score 1 33ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > reports a fuzzy match with a score below 1 7ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > ignores case and outer spaces, still scoring 1 7ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > picks the exact name over a fuzzy row that scores as high 10ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > throws NotFoundError for a fuzzy-only match when exactOnly 7ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > throws NotFoundError, not AmbiguousEntityError, for tied fuzzy rows when exactOnly 10ms
 ✓ |core| src/services/entity.service.test.ts > entityService.getByName ties (T-183 follow-up) > getByNameWithMatch (T-188) > throws AmbiguousEntityError for two exact rows under different parents 9ms
      Tests  7 passed | 95 skipped (102)
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > flags a fuzzy match with its score and the query 48ms
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > returns NOT_FOUND for a fuzzy-only match with exact: true 8ms
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > reports exact with score 1 despite case and outer spaces 10ms
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > returns the exact name over a longer one 11ms
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > omits match on an entityId lookup 9ms
 ✓ src/tools/get-entity.test.ts > get_entity tool > match quality (T-188) > rejects exact together with entityId 5ms
      Tests  6 passed | 18 skipped (24)
```

## Exit condition check

- Fuzzy match on "Ash Keep — Caldera Heat", score below 1: `get-entity.test.ts`, "flags a fuzzy match with its score and the query".
- `exact: true` gives `NOT_FOUND`: "returns NOT_FOUND for a fuzzy-only match with exact: true".
- `"  ash keep "` is exact with score 1: "reports exact with score 1 despite case and outer spaces".
- "Ash Keep" wins over "Ash Keep Gate": "returns the exact name over a longer one".
- No `match` on id lookups: "omits match on an entityId lookup".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse map was enough. 0 retries.

## Anything Alex must decide

None. The milestone box in `MILESTONES_BUGS.md` is left for the orchestrator.
