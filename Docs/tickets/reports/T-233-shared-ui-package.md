# T-233 — Shared UI package from the website's components

**Outcome:** shipped
**Branch:** feat/m-obs/t-233-shared-ui-package
**Diff:** 70 files changed, 265 insertions(+), 204 deletions(-)
**Complexity tier:** L
**Strategy-gate flag:** yes (resolved: G-052)

## What shipped

`@questlog/ui` (`packages/ui`) holds `Button`, `Chip`, `Card`, `Modal`, `Textarea`, `PageContainer`/`PageHeader` and the style presets, with their tests. `apps/web` imports them from there, with no re-exports left behind.

## Test evidence

Red, with the tests moved and the sources not yet:

```
Error: Failed to resolve import "./Button.js" from "src/buttons/Button.test.tsx". Does the file exist?
 Test Files  5 failed (5)
      Tests  no tests
```

`apps/web` before the move: `Test Files 53 passed (53)`, `Tests 365 passed (365)`. After: web 48 files / 321 tests, ui 5 files / 44 tests (53 / 365 together).

`pnpm lint` 10/10 tasks, `pnpm typecheck` 10/10, `pnpm build` 4/4. `turbo test --concurrency=2`, 9/9 tasks:

```
ui                        5 files    44 tests passed
observability            11 files    64 tests passed
observability-dashboard  15 files    77 tests passed
server                   22 files   359 tests passed
ci                       36 files  1428 tests passed
mcp-stdio                 2 files     5 tests passed
web                      48 files   321 tests passed
mcp                      36 files   240 tests passed
core                     47 files   910 tests passed
```

`pnpm --filter @questlog/web test:ui`: `16 passed (1.0m)`.

## Exit condition check

- Tests, typecheck, lint: above.
- `apps/web` tests pass: no test file left in `apps/web` changed. In the moved `Card.test.tsx`, the link test now wraps in `MemoryRouter` instead of the website's `renderWithRouter` helper.
- Moved tests run under `packages/ui`: 44 tests.
- No import of a moved path under `apps/web/src`: checked by grep. Boundary and dead-code guards pass.
- Website unchanged: the built CSS differs from `develop`'s only by the unused `.ring` utility and its `--tw-*` defaults (see the implementation note).
- Dockerfile: Docker was not available. The `deps`, `build` and `prod-deps` steps were run by hand in a folder holding only what each stage copies; all passed. No image was built.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan named every file, so the move was mostly mechanical. 0 retries on the code; one rerun of `pnpm test` after passing turbo's `--concurrency` through the wrong command.

## Anything Alex must decide

None. `Docs/STYLE_AUDIT.md` still names `apps/web/src/components/styles.ts`; it is outside this ticket's files.
