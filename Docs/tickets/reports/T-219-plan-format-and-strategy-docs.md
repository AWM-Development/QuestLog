# T-219 — Ticket plan format, Haiku option and one-page strategy docs

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-219-plan-format-and-strategy-docs
**Diff:** docs, skills and commands only
**Complexity tier:** D
**Strategy-gate flag:** no

## What shipped

Tickets may name Haiku and carry a `## Plan`. Strategy docs fit one page and have a `Rank:`; `/ungate` takes the lowest rank or the gate named. The eight open gates are ranked. No rewrite of existing tickets or gates beyond the rank line.

### Proposed ranks

| Rank | Gate | Reason |
|---|---|---|
| 1 | G-052 shared UI convention | Settles how new website screens are built |
| 2 | G-051 dashboard hosting | Website hosting; G-058 already chose how the web app is served |
| 3 | G-054 entity text cap | Small decision; matters once child entities ship |
| 4 | G-056 entity content in search | Child rooms make unsearchable entity text worse |
| 5 | G-055 typed relationships | Comes before change sets, which may edit relationships |
| 6 | G-057 change sets | Largest design |
| 7 | G-049 encounter balancing | Needs the CR columns from T-175 first |
| 8 | G-050 MCP sampling | Blocks nothing |

### Existing ticket in the new format (T-206, not changed on disk)

````markdown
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

Mockup: none

Runner: claude-code

Model: sonnet

Scope: One command that boots the API and web app on seeded local data, screenshots SourcesPage at 375, 768 and 1280 px and checks its accessibility.

Out of scope: Website sign-in (G-058). Other pages. CI wiring. Fixing accessibility problems it finds: file them.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `pnpm --filter @questlog/web test:e2e` runs green from a clean checkout (after install, migrate and `playwright install chromium`) and writes three screenshots
  - the test fails if the page shows its load error
  - a search of the production web bundle finds no token

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.12),
  Docs/implementation-notes.d/T-206.md written if any non-obvious decision was made,
  Docs/changelog.d/T-206.md written, morning report written.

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
````

### Existing gate in the new format (G-054, only its rank changed on disk)

````markdown
# G-054 — Per-entity text cap once entities have sub-entities

Gate type: 🧠 strategy

Rank: 3

Milestone ref: M-BUG.8 (`Docs/milestones/MILESTONES_BUGS.md`)

Opened: 2026-10-01 — by Alex/agent during planning

Context files (load ONLY these):
  - Docs/archive/FIELD_REPORT_ASH_KEEP_2026-10.md

Open question: Once a big place can be split into rooms, should one entry still stop at 2,000 characters?

Blocks: nothing ticketed; the Ash Keep migration.

## Why now
Rooms in Ash Keep average about 2,300 characters, so the limit binds even after the split.

## Options
| | Keep 2,000 | One higher limit | A limit per type |
|---|---|---|---|
| Gain | Nothing to build | Rooms fit | Room for big types only |
| Cost | Split further or spill into DM notes | Longer reads and rewrites | More rules to explain |

## Recommendation
Draft only: one higher limit of 4,000. It covers the average room without allowing one endless entry.

## If Alex says yes
One small ticket raising the limit everywhere it applies.

## Hard to undo
Lowering it later would strand entries already over the old limit.
````

## Test evidence

```
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
  Time:    114ms >>> FULL TURBO
lint: pass
```

No typecheck, build or test suites: docs only.

## Exit condition check

- Lint clean: above. Typecheck and tests: no code changed, not run.
- No rule says Sonnet is the only model or that gates resolve oldest first: searched `.claude`, `AGENTS.md` and `Docs/tickets/*.md`.
- One ticket and one gate shown in the new format: above.
- Guards on the new format: the scope guard's own functions parsed the T-206 example with `Model: haiku` with no failures or warnings. No guard code changed.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Waited for PR 354 to merge before branching. 0 retries. Usage/cost capture skipped, per the lane rules.

## Anything Alex must decide

The proposed ranks, above. Change any of them.
