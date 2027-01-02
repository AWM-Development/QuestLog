# T-730 — Unsaved session text is shown nowhere once its editor is closed

**Outcome:** shipped
**Branch:** fix/m-bug/t-730-unsaved-text-warning
**Diff:** 5 code files in `apps/web/src`, plus the changelog fragment and this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

When a save is failing and no session editor is open, the website says so across the top of every signed-in page. Closing or reloading the tab while any session text is unsaved asks for confirmation.

## Test evidence

Red, before the code: `Tests  3 failed | 9 passed (12)`, `Test Files  2 failed (2)` (the three shell tests failed; the hook test file could not import the hook).

Green:

```
apps/web: pnpm exec vitest run    Test Files  49 passed (49)    Tests  338 passed (338)
pnpm lint                         Tasks: 9 successful, 9 total
pnpm typecheck                    Tasks: 9 successful, 9 total
pnpm build                        Tasks: 3 successful, 3 total
pnpm --filter @questlog/web test:ui    36 passed (1.4m)
```

After the review finding (signing out dropped the warning), the listener moved into `session-saver.ts`. The new shell test failed first (`Tests 1 failed | 12 passed (13)`). The block above is the run after the fix; a temporary browser test of type, leave, sign out, close tab raised the dialog (1 passed).

## Exit condition check

- Message with no editor open and a save failing, gone once it lands: `AppShell.test.tsx`, "shows while a save fails with no editor open, until a retry lands".
- Leave warning only while unsaved: `session-saver.test.ts`, and `AppShell.test.tsx`, "keeps the leave warning after the shell unmounts".
- Also checked in Chromium at 375, 768 and 1280 px with a temporary, uncommitted Playwright file: with saves blocked, the message showed above the rail and page without page scroll, closing the tab raised a `beforeunload` dialog, and after unblocking the message went and the tab closed without one (3 passed).

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan was enough. 0 retries.

## Anything Alex must decide

No `*.e2e.ts` check was committed for this behaviour: `apps/web/e2e/` is outside the plan's Files in scope.
