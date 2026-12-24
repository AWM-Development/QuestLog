# T-206 — Playwright harness with screenshots and accessibility checks

Milestone ref: M-AUTOPILOT.12 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-206-playwright-harness

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 8 (item 4)
  - apps/web/package.json
  - apps/web/vite.config.ts
  - apps/web/src/lib/trpc.ts
  - apps/web/src/router.tsx
  - apps/web/src/features/sources/pages/SourcesPage.tsx
  - packages/core/src/db/test-helpers.ts
  - apps/server/src/search.e2e.test.ts
  - .gitignore
  - Docs/DEVELOPMENT_GUIDE.md
  - pnpm-lock.yaml (changed by pnpm; don't read)
  - .github/workflows/ci.yml
  - .claude/launch.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Add Playwright and its axe integration to `apps/web`, with one command that boots the API and web app on seeded local data.
  2. Capture screenshots at 375, 768 and 1280 px and run accessibility checks on the page.
  3. Supply the test session's token from the test runner only. It must never be built into the web bundle.
  4. First test: SourcesPage loads seeded sources at all three widths.

Out of scope: Website sign-in (G-058). Tests for other pages. Fixing accessibility problems it finds: file them.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - one documented command runs green from a clean checkout and writes three screenshots
  - the test fails if the page shows its load error
  - a search of the production web bundle finds no token

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.12),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.

## Plan

**Goal:** Anyone can check with one command that the sources page loads and is accessible on phone, tablet and desktop.

**Steps:**
  1. Add the dependencies, the `test:e2e` script and ignores for Playwright output — `apps/web/package.json`, `pnpm-lock.yaml`, `.gitignore`
  2. Config that starts the API and Vite, both on the local test database, with `VITE_API_URL` set — `apps/web/playwright.config.ts`
  3. Seed one campaign and two finished sources (not pending: the server processes pending imports at startup) and issue a token in the runner — `apps/web/e2e/seed.ts`
  4. Add the token to `/trpc` requests only, with `page.route`, so it never reaches the bundle or other hosts — `apps/web/e2e/sources.e2e.ts`
  5. Open `/campaign/:id/sources` at three widths, assert the seeded titles, run axe, save screenshots — `apps/web/e2e/sources.e2e.ts`
  6. Document the command — `Docs/DEVELOPMENT_GUIDE.md`

**Reuse map:**
  - test database and token → `createTestDb` and `createAccessToken` in `packages/core/src/db/test-helpers.ts`
  - seeding → `campaignService.create`, `sourceService.create` and `updateStatus`, as `apps/server/src/search.e2e.test.ts` uses them
  - API boot → `pnpm --filter @questlog/server dev`; web boot → `pnpm --filter @questlog/web dev`

**New abstractions allowed:** dev dependencies `@playwright/test`, `@axe-core/playwright` and `@questlog/core` (workspace) in `apps/web`

**Files in scope:**
  - apps/web/package.json
  - apps/web/playwright.config.ts (new)
  - apps/web/e2e/seed.ts (new)
  - apps/web/e2e/sources.e2e.ts (new)
  - .gitignore
  - Docs/DEVELOPMENT_GUIDE.md
  - pnpm-lock.yaml

**Tests:** `sources.e2e.ts` fails before (no script or config). After: seeded titles show at all three widths, the load-error text is absent, and a production build contains no issued token. Run it once without the token to show it fails.

**Risk:** escalate — new dependencies, and it handles an access token.

**Agent:** Sonnet

As built: the script is `test:ui`, not `test:e2e`, so the release check's `turbo test:e2e` does not run it.
