# T-185 — item_templates table + template CRUD (create/list)

**Outcome:** shipped
**Branch:** feat/m-itemtemplate/t-185-item-templates-schema-and-crud
**Diff:** 22 files changed (see the PR for line counts)
**Complexity tier:** M
**Strategy-gate flag:** yes (resolved by G-042)

## What shipped

A DM can save item templates to a library that every campaign shares (`create_item_template`) and list them in full (`list_item_templates`).

## Test evidence

Red, before the implementation:

```
core: Error: Cannot find module './item-template.service.js'  Test Files 1 failed (1)
mcp:  item-templates.test.ts  Test Files 1 failed (1), Tests 4 failed (4)  (Tool create_item_template not found)
```

Green:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
✓ |core| src/services/item-template.service.test.ts (2 tests) 61ms
✓ src/tools/item-templates.test.ts (4 tests) 60ms
✓ src/contract/contract.test.ts (3 tests) 30ms
✓ src/content/onboarding-instructions.test.ts (1 test) 3ms
✓ src/content/validators-barrel-drift.test.ts (1 test) 3ms
✓ src/tools/campaign-scoping.test.ts (3 tests) 3ms
core            Test Files  45 passed (45)   Tests  846 passed (846)
mcp             Test Files  36 passed (36)   Tests  232 passed (232)
```

`packages/shared` has no test script. Other packages' suites were left to CI.

## Exit condition check

- Tests, typecheck and lint: above.
- `campaign-scoping.test.ts`, `onboarding-instructions.test.ts` and `validators-barrel-drift.test.ts` pass unedited, in the mcp run.
- `item-template.service.test.ts` covers create and list with and without optional fields, and `getById` with an unknown id.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was complete; no extra context was needed beyond the files its reuse map names.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck (formatting in two new files).

## Anything Alex must decide

Approval to merge: the plan marks the risk as escalate, because `contract.test.ts` gains one entry in `TOOLS_WITHOUT_INPUT`.
