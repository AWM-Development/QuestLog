# T-234 — Dashboard shell and Log view on the website's styling

**Outcome:** shipped
**Branch:** feat/m-obs/t-234-dashboard-shell-and-log-shared-ui
**Diff:** see the PR
**Complexity tier:** M
**Strategy-gate flag:** yes (G-052, resolved)

## What shipped

The dashboard's header and Log view use `@questlog/ui` and inline style objects. `packages/ui` has four status `Chip` variants and `StateMessage`.

## Test evidence

Red first: 4 `Chip` variant tests and `StateMessage` failed in `packages/ui`; the `aria-pressed` and nav hover tests failed in the dashboard.

```
pnpm lint        Tasks: 10 successful, 10 total
pnpm typecheck   Tasks: 10 successful, 10 total
pnpm build       Tasks: 4 successful, 4 total
@questlog/ui                       Test Files 6 passed (6)    Tests 50 passed (50)
@questlog/observability-dashboard  Test Files 16 passed (16)  Tests 79 passed (79)
@questlog/web                      Test Files 48 passed (48)  Tests 321 passed (321)
@questlog/web test:ui              16 passed (45.9s)
  ✓  16 e2e/sources.e2e.ts:62:1 › production bundle holds no passphrase or access token (4.2s)
```

## Exit condition check

- Tests, typecheck, lint: above.
- No `className` in `ChromeHeader.tsx` or `features/log/`: `grep -rn className` finds nothing.
- Class assertions replaced: `LogFilterBar.test.tsx` asserts `aria-pressed`; `LogEntry.test.tsx` asserts `data-outcome` and text.
- Screenshots: taken before and after at 1280 px and 375 px. They are not attached to the PR (REST cannot upload an image); they are in the worktree's `tmp/`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse map and token list were accurate.

**Retry log:** 0 retries.

## Anything Alex must decide

- `Button` leaves the wrong border colour after the pointer leaves (seen on Add Comment; the website has the same). Fixing it is a `packages/ui` change outside this ticket.
