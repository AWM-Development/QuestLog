# T-206 — Playwright harness with screenshots and accessibility checks

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-206-playwright-harness
**Diff:** test harness, two exact-version dev dependencies, docs
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

`pnpm --filter @questlog/web test:ui` sets up this worktree's database, boots the API and web app, screenshots the sources page at 375, 768 and 1280 px, fails on new serious or critical accessibility findings, and searches a production build for the issued token.

## Test evidence

Fresh worktree with no `.env`, after `pnpm install`, run at the same time as a second lane (both passed):

```
  ✓  1 e2e/sources.e2e.ts:66:2 › sources page at 375px (531ms)
  ✓  2 e2e/sources.e2e.ts:66:2 › sources page at 768px (468ms)
  ✓  3 e2e/sources.e2e.ts:66:2 › sources page at 1280px (438ms)
  ✓  4 e2e/sources.e2e.ts:102:1 › production bundle holds no access token (2.0s)
  4 passed (8.2s)
```

Red, with the `signIn` call commented out:

```
  ✘  1 e2e/sources.e2e.ts:66:2 › sources page at 375px (12.6s)
  ✘  2 e2e/sources.e2e.ts:66:2 › sources page at 768px (12.7s)
  ✘  3 e2e/sources.e2e.ts:66:2 › sources page at 1280px (12.6s)
    Locator:  getByText('Failed to load sources')
    Expected: 0
    Received: 1
  3 failed
```

Red, with the token forced into the build:

```
  ✘  4 e2e/sources.e2e.ts:102:1 › production bundle holds no access token (1.9s)
    Expected: false
    Received: true
```

`pnpm turbo lint typecheck build`, then the web and ci suites:

```
 Tasks:    22 successful, 22 total
 Test Files  46 passed (46)
      Tests  262 passed (262)
 Test Files  12 passed (12)
      Tests  389 passed (389)
```

## Exit condition check

- Tests, typecheck, lint: above. `e2e/` and the config are outside the package's `tsc`; checked once with a temporary tsconfig, exit 0.
- One command, three screenshots: the fresh-worktree run above. Chromium was already cached then; the first run on this machine downloaded it through the same command.
- Fails on the load error: first red run.
- No token in the bundle: fourth test, which builds `apps/web`; second red run shows it can fail.
- Release check unaffected: `pnpm turbo test:e2e --dry=json` shows `@questlog/web#test:e2e` as nonexistent. `vitest list` in `apps/web` shows no e2e file.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One retry (environment_setup): Playwright could not resolve `.js` specifiers into `@questlog/core`. Usage/cost capture skipped, per the lane rules.

## Anything Alex must decide

- File a ticket for the baselined accessibility findings, the same at all three widths: two status dots with `aria-label` on a role-less `div` (`aria-prohibited-attr`), and seven `--text-muted` texts below contrast (3.37:1 on the page, 2.98:1 in source rows).
- `apps/web/tsconfig.json` could include `e2e` and the config (needs `allowImportingTsExtensions` and Node types); outside this ticket's files.
- Screenshots use fallback fonts, because Google Fonts is blocked.
