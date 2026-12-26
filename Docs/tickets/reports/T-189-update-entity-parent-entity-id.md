# T-189 — update_entity can set or clear parentEntityId

**Outcome:** shipped
**Branch:** feat/m-bug/t-189-update-entity-parent-entity-id
**Diff:** 9 source, test and snapshot files under `packages/`, plus this report, a changelog entry and a note
**Complexity tier:** M
**Strategy-gate flag:** yes (the decision is G-053's, already resolved)

## What shipped

An existing entity can be moved under another one, or detached, through the `update_entity` preview and `confirm_update_entity`. A self-parent or loop is refused at both steps.

## Test evidence

Red, before the code:

```
packages/core entity.service.test.ts:  Tests  8 failed | 103 passed (111)
packages/mcp update-entity and tool-descriptions tests:  Tests  6 failed | 51 passed (57)
```

Green, `pnpm test` (exit 0, 8 of 8 tasks):

```
@questlog/core:test:       Tests  839 passed (839)
@questlog/ci:test:       Tests  1240 passed (1240)
@questlog/server:test:       Tests  319 passed (319)
@questlog/web:test:       Tests  293 passed (293)
@questlog/mcp:test:       Tests  219 passed (219)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/observability:test:       Tests  57 passed (57)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/mcp:test:  ✓ src/tools/update-entity.test.ts (13 tests) 809ms
@questlog/core:test:  ✓ |core| src/services/entity.service.test.ts (111 tests) 1737ms
@questlog/mcp:test:  ✓ src/content/tool-descriptions.test.ts (44 tests) 4ms
```

`pnpm lint` (9 of 9 tasks), `pnpm typecheck` (9 of 9) and `pnpm build` (4 of 4) pass.

## Exit condition check

- All tests green, typecheck and lint clean: above.
- Preview shows `before.parentEntityId` null and `after` the parent; after confirm, `get_entity` and `list_entities` agree: `update-entity.test.ts`, "previews, then confirms, moving an entity under a parent and detaching it".
- `parentEntityId: null` detaches: same test.
- Self-parent and loop are `VALIDATION_ERROR`: "rejects a self-parent and a loop without creating a preview".
- Another campaign's parent is `NOT_FOUND` with no preview: "returns NOT_FOUND for another campaign's parent without creating a preview".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

No retries. The T-175 stat-block test compares the whole preview, so it needed `parentEntityId: null` added to its expected object.

## Anything Alex must decide

Nothing. Known limit, recorded in the implementation note: the loop check locks no rows.
