# T-135 — Refactor `llm.service.test.ts` to use `createLlmService`'s DI parameter

**Outcome:** shipped
**Branch:** chore/m-audit/t-135-llm-service-test-mocking-convention
**Diff:** 4 files changed (test file, changelog fragment, implementation note, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`llm.service.test.ts` no longer mocks `@anthropic-ai/sdk`. Each suite builds `createLlmService(mockClient)` in `beforeEach`, where `mockClient` is `{ messages: { create, stream } }`. The 429 error cases use the real `Anthropic.APIError`. The test count is unchanged at 24.

## Test evidence

No red-first step: the plan limits this to a test-only change.

Core test file, after the change:

```
 ✓ |core| src/services/llm.service.test.ts (24 tests) 12ms
 Tests  24 passed (24)
```

Mutation check: `throw wrapError(error)` replaced with `throw error` in `callClaude`, service file reverted afterwards:

```
 × llmService.callClaude > wraps Anthropic API errors in LlmApiError
 × llmService.callClaude > wraps timeout errors
 Tests  2 failed | 22 passed (24)
```

Full core package:

```
 Test Files  42 passed (42)
      Tests  789 passed (789)
```

`pnpm lint`: 9 successful, 9 total (core: "Checked 91 files. No fixes applied."). `pnpm typecheck`: 9 successful, 9 total.

## Exit condition check

- Tests green, typecheck and lint clean: see above.
- No `vi.mock("@anthropic-ai/sdk"` in the file: `grep` returns nothing.
- Every test constructs its own service: each suite's `beforeEach` calls `createLlmService(mockClient)`; the `buildSystemPrompt` tests are pure and need no service.
- `.claude/rules/backend.md` unchanged: it already describes the DI seam.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Tight run. The ticket's Context files were enough; no mid-ticket context pull. The `vi.mock` removal needed no source change because the SDK constructor is lazy about the API key.

**Retry log:** 0 retries.
