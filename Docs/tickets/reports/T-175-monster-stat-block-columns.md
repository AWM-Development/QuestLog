# T-175 — monster stat-block columns on entities

**Outcome:** shipped
**Branch:** feat/m-statblock/t-175-monster-stat-block-columns
**Diff:** code, tests, migration `0022` and the contract snapshot; see the PR
**Complexity tier:** M
**Strategy-gate flag:** yes (schema decision resolved by `G-036`)

## What shipped

A monster's stat block can be stored on its entity, at creation or through `update_entity` / `confirm_update_entity`. The migration only adds nullable columns.

## Test evidence

Before the implementation: `mcp` create/update files 5 failed, 13 passed; `core` entity service file 3 failed, 92 passed.

After, `pnpm lint` 9/9 tasks, `pnpm typecheck` 9/9, `pnpm build` 4/4, `TURBO_FORCE=true pnpm test` 8/8:

```
mcp-stdio                Tests     5 passed (5)
observability-dashboard  Tests    77 passed (77)
observability            Tests    55 passed (55)
server                   Tests   228 passed (228)
web                      Tests   262 passed (262)
ci                       Tests  1001 passed (1001)
mcp                      Tests   192 passed (192)
core                     Tests   763 passed (763)
```

`pnpm --filter @questlog/mcp contract:update`: 2 passed.

The new cases, from a verbose run:

```
 RUN  v3.2.4 /home/user/QuestLog/tmp/worktrees/T-175/packages/mcp
 ✓ src/tools/create-entity.test.ts > create_entity tool > persists a monster's full stat block (T-175) 19ms
 ✓ src/tools/create-entity.test.ts > create_entity tool > persists the stat block when created with linkedEntityId (T-175) 34ms
 ✓ src/tools/create-entity.test.ts > create_entity tool > leaves every stat-block column null when none are given (T-175) 16ms
 ✓ src/tools/create-entity.test.ts > create_entity tool > rejects a trait without a description (T-175) 12ms
 ✓ src/tools/update-entity.test.ts > update_entity + confirm_update_entity tools > previews and confirms a change to two stat-block fields only (T-175) 20ms
 RUN  v3.2.4 /home/user/QuestLog/tmp/worktrees/T-175/packages/core
 ✓ |core| src/services/entity.service.test.ts > entityService.update > sets and overwrites stat-block fields, leaving the others (T-175) 3ms
 ✓ |core| src/services/entity.service.test.ts > entityService.update > accepts an update holding only a stat-block field (T-175) 3ms
 ✓ |core| src/services/entity.service.test.ts > entityService.update > bounds stat-block values (T-175) 5ms
```

## Exit condition check

- Tests, typecheck, lint: above.
- `campaign-scoping.test.ts`: unmodified, passes in the `core` run.
- Full stat block on create, readable through `getById`, and all `null` for an npc: `create-entity.test.ts` (T-175 cases).
- Preview and confirm change only the given fields: `update-entity.test.ts` (T-175 case).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan lists `packages/shared/src/validators/entity.test.ts`, but `shared` has no test runner, so the validator tests are in `entity.service.test.ts`.

**Retry log:** 0 retries.

## Anything Alex must decide

- `borrow_entity` does not copy stat-block fields, so a borrowed monster arrives without them. Possible follow-up.
- A stat-block field can be overwritten but not cleared back to `null`, as with `dmNotes`.
- `saves` keys are not restricted to the six ability abbreviations.
