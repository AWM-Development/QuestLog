# T-771 — MCP Apps test card on the dev server

**Outcome:** shipped
**Branch:** feat/m-statblock/t-771-mcp-apps-test-card
**Diff:** see the PR
**Complexity tier:** not given in the ticket
**Strategy-gate flag:** yes

## What shipped

A `show_test_card` tool and its `ui://` page, behind `MCP_TEST_CARD`, set in `fly.dev.toml` only.

## Test evidence

```
pnpm lint        Tasks: 9 successful, 9 total
pnpm typecheck   Tasks: 9 successful, 9 total
pnpm build       Tasks: 4 successful, 4 total
dead-code:check  Dead-code guard passed — no new findings
@questlog/server Test Files 22 passed (22)   Tests 360 passed (360)
@questlog/mcp    Test Files 37 passed (37)   Tests 249 passed (249)

 ✓ src/server.test.ts (1 test) 30111ms
 ✓ src/content/onboarding-instructions.test.ts (1 test) 6ms
 ✓ src/tools/show-test-card.test.ts (7 tests) 58ms
 ✓ src/contract/contract.test.ts (4 tests) 34ms
```

Red first: `show-test-card.test.ts` failed on the missing page builder, and the new route test failed with `show_test_card` not listed.

## Exit condition check

- **All tests green:** the two affected suites pass, as above. Typecheck and lint are clean.
- **Option on:** `show-test-card.test.ts` checks the listing with its `resourceUri`, the media type and all three parts of the result.
- **Option off:** the same file checks that the tool is not listed and that no resource is offered. `contract.test.ts` and its snapshot are unchanged and pass.
- **No address of another site:** `show-test-card.test.ts`, "loads nothing from another address".

**Shipped form:** `apps/server/dist` was copied beside a production-only install laid out as the Dockerfile does it (no Docker build was run). With the option on, `/mcp` served the tool, the page (`text/html;profile=mcp-app`, 320327 characters) and the three-part result. With it off, the tool was not listed.

**The page in Chromium**, in a sandboxed iframe under `app-bridge`, 375 px wide, with a policy that blocks all outside loads:

- With `_meta`, light and dark: the full stat block with its table, 1484 px tall (more than one phone screen), no sideways scroll, and "arrived" for both parts.
- Without `_meta`: a short plain card (name, size and type, armour class, hit points, speed, text), "structuredContent: arrived", "_meta: missing".
- No theme from the host, system dark: dark. Host dark, system light: dark.
- No result: "No tool result has arrived yet."
- No network requests and no console errors or warnings in any case.

Not checked: the Claude apps themselves, which is what the card is for.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

**Retry log:** 2 retries: 1 `genuine_bug_caught_by_test` (a false positive: the new test's `url(` pattern matched the library's `new URL(...)` address check, so the pattern was narrowed), 1 `mechanical_lint_typecheck` (formatting).

## Anything Alex must decide

- `knip.jsonc` ignores the new dependency for `packages/mcp` as well as `apps/server`.
- `fly.dev.toml`, `mcp-http.routes.ts` and `knip.jsonc` are on the must-approve list.
