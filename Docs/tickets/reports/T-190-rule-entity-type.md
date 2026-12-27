# T-190 — `rule` entity type for campaign-specific mechanics

**Outcome:** shipped
**Branch:** feat/m-bug/t-190-rule-entity-type
**Diff:** 7 source and test files, plus the changelog fragment, implementation note and this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A house rule can be stored and listed as type `rule` instead of as a location. No migration: the column is plain text.

## Test evidence

Red, before the change (`-t T-190`):

```
× create_entity tool > stores an entity of type rule (T-190)
× list_entities tool > returns only rule entities when type is rule (T-190)
× entityService.detectCandidates > names every entity type in the extraction prompt's prose list (T-190)
  → expected 'NPC, location, faction, item, or stor…' to contain 'player character'
```

Green, the same tests after the change:

```
✓ src/tools/create-entity.test.ts > create_entity tool > stores an entity of type rule (T-190)
✓ src/tools/list-entities.test.ts > list_entities tool > returns only rule entities when type is rule (T-190)
✓ |core| src/services/entity.service.test.ts > entityService.detectCandidates > names every entity type in the extraction prompt's prose list (T-190)
```

Whole run: `pnpm lint` 9/9 tasks, `pnpm typecheck` 9/9 tasks, `pnpm build` passed, `turbo test --continue --concurrency=1` 8/8 tasks:

```
core           Test Files 47 passed (47)   Tests  875 passed (875)
mcp            Test Files 36 passed (36)   Tests  240 passed (240)
server         Test Files 22 passed (22)   Tests  357 passed (357)
```

## Exit condition check

- `ENTITY_TYPES` includes `"rule"`: `packages/shared/src/constants/index.ts`.
- `create_entity` with `type: "rule"` persists it: `create-entity.test.ts`.
- `list_entities({ type: "rule" })` returns only the rule, not the seeded `npc` and `location`: `list-entities.test.ts`.
- `LIST_ENTITIES_DESCRIPTION` names all eight types: the contract snapshot diff.

The ticket's milestone checkbox does not apply with `ticketSource: issues`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The rule wording sits inside the first sentence of `CREATE_ENTITY_DESCRIPTION` because an existing test (T-139) requires `Direct write —` to be the second sentence.

**Retry log:** 2 retries: 1 mechanical_lint_typecheck (import order), 1 genuine_bug_caught_by_test (T-139 sentence order). Earlier full test runs also hit timeouts in `observability` under machine load; they passed on rerun.

## Anything Alex must decide

Nothing. After merge, the existing "Ash Keep — Caldera Heat" entity in prod can be retyped with `update_entity`; the ticket leaves that to you or an agent.
