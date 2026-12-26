# T-176 — stat_block_templates table + template CRUD + campaign selection

**Outcome:** shipped
**Branch:** feat/m-statblock/t-176-stat-block-templates-crud
**Diff:** code and migration: 21 files changed, 2553 insertions(+), 1 deletion(-), plus this report and a changelog entry
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-036)

## What shipped

A DM can save stat-block templates to a library shared by all campaigns, list them, and pick the one a campaign uses or clear the choice.

## Test evidence

Red, before the code: the service test failed to load (`Cannot find module './stat-block-template.service.js'`), and the tool test gave `Tests 3 failed (3)`.

Green, `pnpm --filter @questlog/mcp test`:

```
 Test Files  35 passed (35)
      Tests  222 passed (222)
```

`packages/core`, `vitest run src/services/stat-block-template src/services/campaign src/db`:

```
 Test Files  13 passed (13)
      Tests  96 passed (96)
```

`apps/server`, `vitest run campaign`:

```
 Test Files  1 passed (1)
      Tests  10 passed (10)
```

`pnpm lint`, `pnpm typecheck`, `pnpm build`:

```
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
 Tasks:    4 successful, 4 total
Cached:    0 cached, 4 total
```

The full `pnpm test` was left to CI, since another lane shared the machine.

## Exit condition check

- Tests, typecheck and lint: above, with the full suite left to CI.
- `campaign-scoping.test.ts` passes unedited: part of the `packages/mcp` run.
- `create` and `list` round-trip; setting persists and is read with `campaignService.getById`; an unknown template throws `NotFoundError`; `null` clears: `stat-block-template.service.test.ts`.
- Onboarding drift check, barrel drift and the tool contract: part of the `packages/mcp` run.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. 1 retry: 1 mechanical_lint_typecheck (import order in the new tool test).

## Anything Alex must decide

None.
