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
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
pnpm test       Tasks: 8 successful, 8 total
  mcp-stdio 5, mcp 187, observability-dashboard 77, observability 55,
  server 228, core 760, ci 1001, web 262 passed
test:ui         4 passed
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
