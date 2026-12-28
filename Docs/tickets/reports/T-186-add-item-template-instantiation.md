# T-186 — add_item template instantiation (snapshot)

**Outcome:** shipped
**Branch:** feat/m-itemtemplate/t-186-add-item-template-instantiation
**Diff:** 8 files changed (6 under `packages/`, this report and a changelog fragment)
**Complexity tier:** S
**Strategy-gate flag:** yes (resolved by G-042)

## What shipped

A DM can add an item to a campaign from a saved template, and change any detail on the way in. The item is a copy of the template at the time it is made.

## Test evidence

Red, before the code: `inventory.service.test.ts` 5 failed, 12 passed; `add-item.test.ts` 2 failed, 8 passed.

`pnpm lint` (9 tasks), `pnpm typecheck` (9 tasks) and `pnpm build` (4 tasks) succeeded. `pnpm turbo test --continue`:

```
core:  ✓ |core| src/services/inventory.service.test.ts (17 tests) 1216ms
mcp:   ✓ src/tools/add-item.test.ts (10 tests) 4002ms
mcp:   ✓ src/contract/contract.test.ts (4 tests) 38ms
mcp:   ✓ src/tools/campaign-scoping.test.ts (3 tests) 4ms
mcp-stdio               Tests  5 passed (5)
observability-dashboard Tests  77 passed (77)
observability           Tests  64 passed (64)
server                  Tests  359 passed (359)
web                     Tests  365 passed (365)
ci                      Tests  1428 passed (1428)
mcp                     Tests  242 passed (242)
core                    Tests  915 passed (915)
Tasks:    8 successful, 8 total
```

The first full run failed two tests in `packages/observability/src/cli.test.ts` (T-182, untouched here), with another lane running on the machine. The run above passed them.

## Exit condition check

- Full template copy, `metadata` included: "copies the template's fields onto the item".
- Caller's `name` wins: "lets the caller's name win over the template's". `value: 0` and an empty description also win.
- Unknown `templateId` throws `NotFoundError`.
- No `templateId`: the existing `addItem` tests pass unedited.
- Neither name nor template: `ValidationError`, through the service and the tool.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was exact; no extra context was needed. 0 retries.

## Anything Alex must decide

None.
