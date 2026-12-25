# T-230 — Sources page: readable text and accessible status

**Outcome:** shipped
**Branch:** feat/m-web/t-230-sources-page-accessibility
**Diff:** 7 source and test files, plus this report, a changelog entry and an implementation note
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

The faint text on the Sources page now uses `--text-secondary`, each status dot is announced as an image named "Imported", and the suggested-entities text matches what the page does. The accessibility baseline is empty and matches on rule, selector and HTML, and a second UI test run no longer force-drops the first one's database.

## Test evidence

Before the fix, with an empty baseline, `test:ui` failed at all three widths with eight findings (two `aria-prohibited-attr`, six `color-contrast`): `3 failed, 1 passed`. `SourceList.test.tsx` failed looking for the dot by role and name: `1 failed | 4 passed`.

After:

```
$ pnpm lint
 Tasks:    9 successful, 9 total
$ pnpm typecheck
 Tasks:    9 successful, 9 total
$ pnpm build
 Tasks:    4 successful, 4 total
$ pnpm test
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  187 passed (187)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  55 passed (55)
@questlog/server:test:  Test Files  20 passed (20)
@questlog/server:test:       Tests  228 passed (228)
@questlog/core:test:  Test Files  41 passed (41)
@questlog/core:test:       Tests  760 passed (760)
@questlog/ci:test:  Test Files  27 passed (27)
@questlog/ci:test:       Tests  1001 passed (1001)
@questlog/web:test:  Test Files  46 passed (46)
@questlog/web:test:       Tests  262 passed (262)
 Tasks:    8 successful, 8 total
$ pnpm --filter @questlog/web test:ui
  ✓  1 e2e/sources.e2e.ts:62:2 › sources page at 375px (1.0s)
  ✓  2 e2e/sources.e2e.ts:62:2 › sources page at 768px (979ms)
  ✓  3 e2e/sources.e2e.ts:62:2 › sources page at 1280px (879ms)
  ✓  4 e2e/sources.e2e.ts:111:1 › production bundle holds no access token (4.0s)
  4 passed (10.9s)
```

## Exit condition check

- Tests, typecheck, lint: above.
- `test:ui` with an empty baseline: 4 passed.
- Screenshots at 375, 768 and 1280 px: in `apps/web/screenshots/` of the ticket's worktree; a cloud session cannot attach them to the PR.

Shown with temporary edits that were not committed:

- A made-up baseline entry fails the run ("baseline entries that match nothing").
- With one colour put back, a baseline entry with the right rule and selector but different HTML fails the run; with the exact HTML it passes.
- A second `test:ui` started during a first one (held open by a 20 s wait) failed at the drop ("is being accessed by other users"); the first finished with 4 passed.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One lint rerun: the longer token name needed a line reformatted.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck.

## Anything Alex must decide

- Whether `--text-muted` should change elsewhere. This page's duplicate prompt, import error and load-failure states, which the seeded run does not show, still take it from shared `Button` (ghost) and `Alert` styles.
- The second-run protection does not cover the few seconds between the first run's seed step and its API start (`Docs/implementation-notes.d/T-230.md`).
