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

The new tests and `log_session`'s existing ones:

```
 ✓ |core| src/services/detector-registry.service.test.ts > detectorRegistry > invokes a registered detector with db and the input and returns its result 3ms
 ✓ |core| src/services/detector-registry.service.test.ts > detectorRegistry > rejects with NotFoundError for an unregistered type 1ms
 ✓ |core| src/services/detector-registry.service.test.ts > detectorRegistry > the "entity" detector > is registered on import and returns the same spans as entityService.detectSpans 29ms
      Tests  3 passed (3)
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > previews a session with a confirmed entity link and writes nothing yet 62ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > creates the session and links the confirmed entity on confirm 35ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > returns a structured not-found error on a second confirm with the same token and does not create a second session 29ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > previews an ambiguous entity mention and does not link it on confirm 27ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > includes chunkPreview and entityConsolidation in the preview for a confirmed entity mention 16ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > chunks + embeds the session content and appends the consolidation note on confirm 35ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > leaves the chunks table and entity description unchanged when a preview is never confirmed 15ms
 ✓ src/tools/log-session.test.ts > log_session + confirm_log_session tools > finds entity mentions through the detector registry with unchanged spans 20ms
      Tests  8 passed (8)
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
