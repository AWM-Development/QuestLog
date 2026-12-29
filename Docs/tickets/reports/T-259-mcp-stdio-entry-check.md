# T-259 — The local MCP server starts from any path

**Outcome:** shipped
**Branch:** fix/m-bug/t-259-mcp-stdio-entry-check
**Diff:** 6 files (3 code and test, 3 wrap-up)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

The local MCP server starts from a folder with a space in its name and through a symlink. Before, it exited 0 with no output.

## Test evidence

Before the fix (`pnpm exec vitest run src/entry-point.test.ts`):

```
× the built bundle's entry check > answers initialize when started from a path with a space 463ms
  → MCP error -32000: Connection closed
× the built bundle's entry check > answers initialize when started from a symlinked path 472ms
  → MCP error -32000: Connection closed
Tests  2 failed (2)
```

By hand, the same bundle started from a plain path printed `QuestLog MCP server ready (stdio)`; the copy with a space and the symlink exited 0 and printed nothing.

After (`pnpm test` in `apps/mcp-stdio`):

```
✓ src/main.test.ts (4 tests)
✓ src/contract.test.ts (1 test)
✓ src/entry-point.test.ts (2 tests)
Test Files  3 passed (3)
     Tests  7 passed (7)
```

`pnpm lint` (10 successful, 10 total), `pnpm typecheck` (10 successful, 10 total) and `pnpm build` (4 successful, 4 total) passed.

## Exit condition check

- Tests, typecheck, lint: above. Only the `mcp-stdio` suite was run, the one affected.
- Built bundle answers `initialize` from a path with a space and through a symlink: `apps/mcp-stdio/src/entry-point.test.ts`.
- `node dist/main.js` from its normal place printed the ready line and exited 0.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed tight: the plan named the cause, the files and the pattern to copy. 0 retries.

## Anything Alex must decide

None. Not checked on macOS or Windows. The e2e suite, which needs the real Voyage API, was not run.
