# T-200 — Generalized freeform-text detector registry + retrofit log_session

**Outcome:** shipped
**Branch:** feat/m-detect/t-200-detector-registry
**Diff:** 5 code files changed, +160/-6 lines, plus changelog, note and this report
**Complexity tier:** L
**Strategy-gate flag:** yes (resolved by `G-041`)

## What shipped

`detectorRegistry` in `packages/core`, with entity-mention detection registered as `"entity"`. `log_session` calls it through the registry, with no behavior change.

## Test evidence

Red, before the registry existed:

```
Error: Cannot find module './detector-registry.service.js' imported from '.../detector-registry.service.test.ts'
 Test Files  1 failed (1)
```

Red, registry added but `log_session` not yet retrofitted:

```
× finds entity mentions through the detector registry with unchanged spans
  → expected "detect" to be called with arguments: [ Anything, 'entity', { …(2) } ]
Number of calls: 0
      Tests  1 failed | 7 passed (8)
```

Green: `pnpm lint && pnpm typecheck && pnpm build` exited 0. `pnpm test`:

```
@questlog/core           Tests  789 passed (789)
@questlog/mcp            Tests  193 passed (193)
@questlog/server         Tests  228 passed (228)
@questlog/web            Tests  262 passed (262)
@questlog/ci             Tests  1078 passed (1078)
@questlog/observability  Tests  57 passed (57)
@questlog/observability-dashboard  Tests  77 passed (77)
@questlog/mcp-stdio      Tests  5 passed (5)
 Tasks:    8 successful, 8 total
```

## Exit condition check

- Tests, typecheck, lint: above.
- Registry: `detector-registry.service.test.ts` covers register then detect, and `NotFoundError` for an unknown type.
- `log_session`: the new test in `log-session.test.ts` spies on `detect` and compares the preview's `confirmed` and `ambiguous` with `entityService.detectSpans` output, both non-empty.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan matched the code. 0 retries. One lint pass failed on import formatting, fixed by Biome (`mechanical_lint_typecheck`).

## Anything Alex must decide

None.
