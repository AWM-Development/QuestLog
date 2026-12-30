# T-203 — delete_source MCP tool (permanent, preview/confirm)

**Outcome:** shipped
**Branch:** feat/m-bug/t-203-delete-source-mcp-tool
**Diff:** 18 files changed (code, tests, contract snapshot, changelog, implementation note, this report)
**Complexity tier:** M
**Strategy-gate flag:** yes (resolved by G-045)

## What shipped

`delete_source` and `confirm_delete_source` permanently delete an uploaded document after showing what goes with it. Web delete and replace now work on a source with entities, and run in one transaction.

## Test evidence

```
$ pnpm lint
 Tasks:    10 successful, 10 total
  Time:    71ms >>> FULL TURBO
$ pnpm typecheck
 Tasks:    10 successful, 10 total
$ pnpm test
@questlog/web:test:  Test Files  48 passed (48)
@questlog/web:test:       Tests  321 passed (321)
@questlog/observability-dashboard:test:  Test Files  16 passed (16)
@questlog/observability-dashboard:test:       Tests  79 passed (79)
@questlog/ui:test:  Test Files  6 passed (6)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  66 passed (66)
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  362 passed (362)
@questlog/ci:test:  Test Files  39 passed (39)
@questlog/ci:test:       Tests  1835 passed (1835)
@questlog/mcp:test:  Test Files  38 passed (38)
@questlog/mcp:test:       Tests  272 passed (272)
@questlog/core:test:  Test Files  49 passed (49)
@questlog/core:test:       Tests  993 passed (993)
 Tasks:    9 successful, 9 total
$ vitest run src/tools/delete-source.test.ts --reporter=verbose
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > previews what would go and changes nothing 61ms
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > deletes the source and its file on confirm, once 35ms
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > refuses when a correction appeared after the preview, deleting nothing 26ms
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > succeeds and logs when the stored file cannot be removed 22ms
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > leaves a pending ingest_entities token for the source not found 26ms
 ✓ src/tools/delete-source.test.ts > delete_source / confirm_delete_source tools > returns NOT_FOUND for another campaign's source 27ms
```

`pnpm build`: 4 successful, 4 total.

Red first: 14 failures in `source.service.test.ts`, 2 in `apps/server/src/routers/source.test.ts` (500 instead of 200), then 9 across `delete-source.test.ts` and `tool-descriptions.test.ts`.

## Exit condition check

- Tests, typecheck, lint: above.
- Service cases (entity unlinked and otherwise unchanged, partway failure, `embedding` just now and two hours old, corrections, other campaign): `source.service.test.ts`.
- Tool cases (preview writes only the token, confirm once, late correction, pending `ingest_entities` token, stored file and storage failure): `delete-source.test.ts`.
- Web `delete` and `replace` with an attached entity: `apps/server/src/routers/source.test.ts`.
- `list_sources` omits the source and `query_lore` returns none of its text: `delete-source.test.ts`, confirm case.
- `campaign-scoping.test.ts` is unmodified and passes; onboarding, tool-description and validator-barrel tests pass. The contract snapshot only gained lines.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's steps and reuse map held; no rework of the design.

**Retry log:** 0 retries on the implementation. One wrong assertion in a new test (`list_sources` returns `{ sources: [] }`).

## Anything Alex must decide

None.
