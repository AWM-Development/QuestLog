# T-177 — stat block template interpolation and markdown rendering

**Outcome:** shipped
**Branch:** feat/m-statblock/t-177-stat-block-markdown-rendering
**Diff:** 9 files changed (service, its test, `get_entity` and its test, `handlebars` dependency and lockfile, three docs)
**Complexity tier:** L
**Strategy-gate flag:** yes (resolved by `G-036`)

## What shipped

Looking up a stat-blocked monster returns its stat block as readable text, laid out by the template the campaign picked.

## Test evidence

Red, before the service and the wiring existed:

```
core stat-block-render: Error: Failed to load url ./stat-block-render.service.js ... Does the file exist?
mcp get-entity: AssertionError: expected undefined to deeply equal { text: '# Ashfang\nAC 15' }
                Tests  1 failed | 27 passed (28)
```

Green (`pnpm lint`, `pnpm typecheck` and `pnpm build` exit 0):

```
== core
 Test Files  45 passed (45)
      Tests  861 passed (861)
== mcp
 Test Files  35 passed (35)
      Tests  232 passed (232)
== server
 Test Files  22 passed (22)
      Tests  357 passed (357)
== stdio
 Test Files  2 passed (2)
      Tests  5 passed (5)
```

The two new test files' runs:

```
 ✓ |core| src/services/stat-block-render.service.test.ts (17 tests) 150ms
 Test Files  1 passed (1)
      Tests  17 passed (17)
 ✓ src/tools/get-entity.test.ts (28 tests) 324ms
 Test Files  1 passed (1)
      Tests  28 passed (28)
```

Built binaries, started with `node`:

```
apps/mcp-stdio/dist/main.js: QuestLog MCP server ready (stdio)
  get_entity through it: {"text":"# Ashfang\n**AC** 15"}
apps/server/dist/main.js: [observability] comment endpoints disabled — OBSERVABILITY_DATABASE_URL environment variable is required
  Server listening on http://localhost:3977
```

## Exit condition check

- Tests, typecheck and lint: above.
- Whole-text render of a full monster, and a `<script>` in a trait staying escaped: `stat-block-render.service.test.ts`, "renders a full monster through every placeholder category".
- `statBlock` present, and absent with no template, no stat fields or a non-monster: `get-entity.test.ts`, "stat block (T-177)". The three absence cases also passed before the change, as they must.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Two retries, both `genuine_bug_caught_by_test`: nested block ends gave extra blank lines, and jsonb returns `skills` in a different key order from the one written (the expected text was corrected). One `mechanical_lint_typecheck`: Biome rejects control characters in regexes.

## Anything Alex must decide

None. `GET_ENTITY_DESCRIPTION` does not mention `statBlock` yet; the plan leaves that to a follow-up.
