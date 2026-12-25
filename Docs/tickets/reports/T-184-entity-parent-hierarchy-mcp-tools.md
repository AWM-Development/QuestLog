# T-184 — MCP tool surface for sub-entities (create/get/list)

**Outcome:** shipped
**Branch:** feat/m-bug/t-184-entity-parent-hierarchy-mcp-tools
**Diff:** 10 files under `packages/`, plus this report and the changelog fragment
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-053)

## What shipped

A calling agent can create a sub-entity, list a parent's children, look a name up under one parent, and see a parent's children on `get_entity`. After an ambiguous name it is told to ask the user.

## Test evidence

Red, `pnpm --filter @questlog/mcp test` before the code: 11 new tests failed (plus `server.test.ts` T-052, which re-runs the suite), for example:

```
AssertionError: expected null to be '9a0ccb78-cf5e-41b3-b2ac-ee32855e30af'   (create_entity persists parentEntityId)
AssertionError: expected 'List entities in a campaign, optional…' to match /parentEntityId/
```

Green, `pnpm lint && pnpm typecheck && pnpm build && pnpm test`:

```
lint       Tasks: 9 successful, 9 total
typecheck  Tasks: 9 successful, 9 total
build      Tasks: 4 successful, 4 total
test       Tasks: 8 successful, 8 total
  observability-dashboard  Tests  77 passed (77)
  mcp-stdio                Tests  5 passed (5)
  observability            Tests  57 passed (57)
  server                   Tests  228 passed (228)
  web                      Tests  262 passed (262)
  ci                       Tests  1078 passed (1078)
  mcp                      Tests  205 passed (205)
  core                     Tests  786 passed (786)

 ✓ src/tools/create-entity.test.ts > create_entity tool > persists parentEntityId and returns it (T-184)
 ✓ src/tools/get-entity.test.ts > get_entity tool > sub-entities (T-184) > returns the child under parentEntityId when names collide
 ✓ src/tools/get-entity.test.ts > get_entity tool > sub-entities (T-184) > includes a children summary on a parent
 ✓ src/tools/list-entities.test.ts > list_entities tool > returns only the children of parentEntityId when passed (T-184)
```

## Exit condition check

- Tests, typecheck, lint: above.
- `create_entity` with `parentEntityId`: `create-entity.test.ts`, "persists parentEntityId and returns it".
- `get_entity` by name and parent: `get-entity.test.ts`, "returns the child under parentEntityId when names collide".
- Name alone across two parents: "returns AMBIGUOUS_ENTITY listing both". This passed before the change, since T-183 already maps the error (so did the no-children case).
- `children` present and absent: "includes a children summary on a parent", "omits children when there are none".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan matched the code, so no extra context was needed.

**Retry log:** 0 retries.

## Anything Alex must decide

None. `get_entity` still publishes an empty input schema (T-240), so only its description tells the model about `parentEntityId`.
