# T-242 — Readable text on every web screen

**Outcome:** shipped
**Branch:** feat/m-web/t-242-readable-text-everywhere
**Diff:** 41 files changed (see the PR for line counts)
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

Text and controls in `apps/web` that used `--text-muted` or `--text-dim` now use `--text-secondary`. A test checks that colour's contrast for every theme, and the UI tests check the campaign list and the Sources load-failure state.

## Test evidence

Red, `test:ui` before the colour changes (campaign list and error state, 3 widths each):

```
  6 failed
  4 passed (44.8s)
```

Contrast test, with the modern theme's `--text-secondary` broken on purpose:

```
      Tests  4 failed | 17 passed (21)
```

Green:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
pnpm --filter @questlog/web test      Test Files 47 passed (47) / Tests 283 passed (283)
pnpm --filter @questlog/web test:ui   10 passed (35.1s)
```

```
  ✓   2 e2e/campaigns.e2e.ts:23:2 › campaign list at 375px (1.1s)
  ✓   4 e2e/sources.e2e.ts:45:2 › sources page load failure at 375px (8.3s)
  ✓  10 e2e/sources.e2e.ts:66:1 › production bundle holds no access token (3.6s)
  10 passed (35.1s)
```

Suites of the other packages were not run locally: nothing under them changed.

After review, hover text moved to `--text-primary` on buttons whose resting colour had become the old hover colour, and component tests were added. Those tests against develop's components:

```
   × Button > ghost variant brightens its text on hover
   × FormField > hint uses the readable colour
      Tests  7 failed | 41 passed (48)
```

and on the branch:

```
 Test Files  47 passed (47)
      Tests  293 passed (293)
  10 passed (40.3s)
```

## Exit condition check

- Tests, typecheck, lint: above.
- `test:ui` with empty baselines: the three `KNOWN_*` lists are empty.
- Contrast per theme and background: `apps/web/src/contrast.test.ts`, 5 themes by 4 backgrounds, all pass. It also fails when a rule naming a theme is not parsed.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

0 retries. The plan's file list and reuse map were enough.

## Anything Alex must decide

- `--text-secondary` on `--bg-focal-hover` is about 4.0:1 in the horror and modern themes (`Docs/implementation-notes.d/T-242.md`).
- Not covered, since they use no faint token: placeholders of ordinary inputs (browser/Tailwind default) and text dimmed with `opacity`.
- Screens other than the campaign list and Sources have no automated accessibility check.
