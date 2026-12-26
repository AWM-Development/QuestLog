# T-240 — Five MCP tools publish an empty input schema

**Outcome:** shipped
**Branch:** fix/m-bug/t-240-tools-publish-empty-input-schema
**Diff:** 19 code, test, snapshot and docs files, plus this report
**Complexity tier:** M (from the ticket)
**Strategy-gate flag:** no (from the ticket)

## What shipped

`update_entity`, `get_entity`, `ingest_text`, `correct_lore` and `encounter` now publish their real arguments. Their cross-field rules are enforced in the handler and return `VALIDATION_ERROR`.

## Test evidence

Red, before any code, for the new contract check:

```
× publishes the input properties of every tool that takes input
+   "correct_lore",
+   "encounter",
+   "get_entity",
    "help",
+   "ingest_text",
    "list_campaigns",
    "list_stat_block_templates",
+   "update_entity",
```

Red for the rejection tests and `parseToolInput`: `Tests  10 failed | 47 passed (57)`.

Green:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
@questlog/mcp                            Test Files 35 passed (35)  Tests 228 passed (228)
@questlog/mcp-stdio                      Test Files  2 passed (2)   Tests   5 passed (5)
apps/server mcp-http.routes.test.ts      Test Files  1 passed (1)   Tests   4 passed (4)
packages/core entity.service.test.ts     Test Files  1 passed (1)   Tests 111 passed (111)
```

The full suite is left to CI. `packages/shared` has no test script.

## Exit condition check

- Tests, typecheck, lint: above (affected packages).
- Snapshot lists real properties: `tools.snapshot.json`; the stdio and HTTP contract tests pass against it.
- A rejection test per tool: `get-entity.test.ts` (all three rules), `ingest-text.test.ts`, `correct-lore.test.ts`, `update-entity.test.ts`, `encounter.test.ts`.
- The check fails for the old form: the red run above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was accurate and no existing test needed its expected text changed. The one addition to check was the guard's `additionalProperties` finding, which the plan did not mention.

## Anything the reviewer flagged that Alex should double-check

- The contract guard reports 13 breaking changes: eight newly required fields, which were already enforced, and `additionalProperties: false` on all five, which the server does not enforce (extra keys are still dropped).
- One narrow case does stop working: `encounter` now rejects a wrong type, including `null`, on a field the chosen action does not use.
