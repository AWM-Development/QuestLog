# T-191 — `update_encounter` + `delete_encounter`: edit and remove saved encounters (preview/confirm)

**Outcome:** shipped
**Branch:** feat/m-generate/t-191-update-delete-saved-encounter
**Diff:** 18 files: the plan's 15, this report, the changelog fragment and the implementation note
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A DM can change a saved encounter's name, notes or roster, or delete it, and sees what will change before confirming. `generate_encounter` now applies the same 100-member limit as `save_encounter`.

## Test evidence

Red, before the code (`vitest run encounter.service` in core, `vitest run encounter` in mcp):

```
FAIL  src/services/encounter.service.test.ts > encounterService > delete > removes the encounter and its member rows, and nothing else
TypeError: encounterService.delete is not a function
     Tests  7 failed | 8 passed (15)
     Tests  10 failed | 30 passed (40)
```

Green: `pnpm lint` exit 0 (10 of 10 tasks), `pnpm typecheck` exit 0 (10 of 10), `pnpm build` exit 0, `pnpm exec turbo test --continue` exit 0:

```
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/ui:test:  Test Files  5 passed (5)
@questlog/ui:test:       Tests  44 passed (44)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  66 passed (66)
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  360 passed (360)
@questlog/web:test:  Test Files  48 passed (48)
@questlog/web:test:       Tests  321 passed (321)
@questlog/ci:test:  Test Files  36 passed (36)
@questlog/ci:test:       Tests  1428 passed (1428)
@questlog/mcp:test:  Test Files  37 passed (37)
@questlog/mcp:test:       Tests  262 passed (262)
@questlog/core:test:  Test Files  47 passed (47)
@questlog/core:test:       Tests  926 passed (926)
 Tasks:    9 successful, 9 total
```

## Exit condition check

- Guards: `campaign-scoping.test.ts`, `onboarding-instructions.test.ts`, `contract.test.ts` and the barrel test are unedited and pass in the run above. The contract snapshot's diff is 120 lines added, 0 removed.
- `update` (name only, `notes: null`, roster replacement with `updatedAt` advanced, rollback on a foreign `entityId`, unknown or other-campaign encounter): `encounter.service.test.ts`, `describe("update")`.
- `delete` (encounter and member rows gone by table query, other encounter and entity kept, unknown or other-campaign encounter): `encounter.service.test.ts`, `describe("delete")`.
- Tools (preview persists nothing until confirm, confirm after deletion is `NOT_FOUND`, no preview for a bad id or no fields): `encounter-persistence.test.ts`.
- 100 generated members accepted, 101 refused: `generate-encounter.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan matched the code; no extra context was needed.

**Retry log:** 0 retries on the ticket's logic. One full test run had a 5 s timeout in `packages/observability/src/cli.test.ts` (environment_setup: shared machine under load, a package this ticket does not touch); the next full run passed. Formatter fixes: mechanical_lint_typecheck.

## Anything Alex must decide

None.
