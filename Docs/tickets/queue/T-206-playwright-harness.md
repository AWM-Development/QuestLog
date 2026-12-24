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
  - packages/core/src/db/test-helpers.ts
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
