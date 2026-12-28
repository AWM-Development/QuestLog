# T-771 — MCP Apps test card on the dev server

**Outcome:** blocked (built and checked; one test needs a file outside `Files in scope`)
**Branch:** feat/m-statblock/t-771-mcp-apps-test-card
**Diff:** see the PR
**Complexity tier:** not given in the ticket
**Strategy-gate flag:** yes

## What shipped

A `show_test_card` tool and its `ui://` page, behind `MCP_TEST_CARD`, set in `fly.dev.toml` only. Not mergeable yet: see the last section.

## Test evidence

```
pnpm lint        Tasks: 9 successful, 9 total
pnpm typecheck   Tasks: 9 successful, 9 total
pnpm build       Tasks: 4 successful, 4 total
dead-code:check  Dead-code guard passed — no new findings
@questlog/server Test Files 22 passed (22)   Tests 360 passed (360)
@questlog/mcp    Test Files 2 failed | 35 passed (37)   Tests 2 failed | 245 passed (247)

   × global-setup DB truncation wiring (T-052) > truncates questlog_test_mcp (this package's own DB), not questlog_test, on a fresh run 23972ms
 ✓ src/tools/show-test-card.test.ts (7 tests) 53ms
 ✓ src/contract/contract.test.ts (4 tests) 38ms
   × ONBOARDING_INSTRUCTIONS drift (T-140) > mentions every currently-registered tool name 8ms
```

The two failures are `onboarding-instructions.test.ts` (`show_test_card` is not in the onboarding text) and `server.test.ts`, which re-runs the same suite. With `show_test_card` added to that test's exempt names, applied and then reverted, the result was 37 files and 247 tests passed.

Red first: `show-test-card.test.ts` failed on the missing page builder, and the new route test failed with `show_test_card` not listed.

## Exit condition check

- **All tests green:** not met, as above. Typecheck and lint are clean.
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

- `packages/mcp/src/content/onboarding-instructions.test.ts` requires every registered tool name in the onboarding text. The plan does not list it. Proposed fix: add it to `Files in scope` and add `show_test_card` to its `EXEMPT_TOOL_NAMES`. Putting the name in the onboarding text instead would tell the prod and stdio servers about a tool they don't have.
- `knip.jsonc` ignores the new dependency for `packages/mcp` as well as `apps/server`.
- `fly.dev.toml`, `mcp-http.routes.ts` and `knip.jsonc` are on the must-approve list.
