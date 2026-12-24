# T-211 — MCP contract test for stdio and HTTP

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-211-mcp-contract-test
**Diff:** snapshot, three transport tests, comparison and guard wiring; no tool changed
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A committed snapshot of all 36 MCP tools, checked against the in-memory, stdio (real `src/main.ts`) and HTTP tool lists. The human-list guard now holds a PR whose snapshot breaks a client relative to its base. `EXPECTED_TOOLS` comes from the snapshot (it listed 16 of 36 before).

## Test evidence

Red: the comparison tests failed to load without `mcp-contract.ts`; the guard tests failed with `mcpContractMatches is not a function`; with `query_lore` renamed in the snapshot, the in-memory, stdio and HTTP tests each failed with the regenerate message.

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
@questlog/ci         Tests  319 passed (319)
@questlog/mcp        Tests  187 passed (187)
@questlog/mcp-stdio  Tests  5 passed (5)
@questlog/server     Tests  212 passed (212)
@questlog/core       Tests  437 passed (437)

 ✓ src/mcp-contract.test.ts > breakingChanges — breaking > flags a removed tool
 ✓ src/mcp-contract.test.ts > breakingChanges — breaking > flags a renamed tool under its old name
 ✓ src/mcp-contract.test.ts > breakingChanges — breaking > flags a new required input
 ✓ src/mcp-contract.test.ts > breakingChanges — not breaking > allows a new tool
 ✓ src/mcp-contract.test.ts > breakingChanges — not breaking > allows a description edit
```

## Exit condition check

- Tests, typecheck, lint: above.
- Removal, rename, new required input count as breaking; new tool and new optional input do not: `packages/ci/src/mcp-contract.test.ts`.
- Stdio and HTTP serve identical contracts: both equal the one snapshot.
- Both smoke scripts pass with the derived list.
- Guard run end to end against a commit renaming a tool in the snapshot: it failed with `tool "query_lore": tool removed or renamed`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped.

**Retry log:** 1 retry: 1 test-fixture mistake (a "removed property" case dropped two properties).

## Anything Alex must decide

- This PR changes `packages/ci`, so it needs the `alex-approved` label.
- An output enum gaining a value, and a loosened output constraint, are not counted as breaking (the ticket lists only removed or retyped).
