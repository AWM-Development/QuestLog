# T-230 — Sources page: readable text and accessible status

Milestone ref: M-WEB.3 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-web/t-230-sources-page-accessibility

Context files (load ONLY these):
  - apps/web/e2e/sources.e2e.ts
  - apps/web/e2e/seed.ts
  - apps/web/src/index.css
  - apps/web/src/features/sources/components/library/SourceListItem.tsx
  - apps/web/src/features/sources/components/library/SuggestedEntities.tsx
  - Docs/DESIGN_SYSTEM.md
  - .claude/rules/frontend.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Fix the findings in the accessibility baseline: six texts in `--text-muted` too faint to read comfortably, and two status dots with no accessible name. Then empty the baseline.
  2. Baseline entries match on content as well as position, and an unused entry fails the run.
  3. Correct the suggested-entities text: it mentions a + that isn't there, and says to wait for processing that has finished.
  4. A second test run in the same worktree must not drop the first one's database.

Out of scope: Changing `--text-muted` on other screens without a look at each: list where else it is used.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `pnpm --filter @questlog/web test:ui` passes with an empty baseline
  - screenshots at 375, 768 and 1280 px are attached to the PR

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-WEB.3), the wrap-up
  files in `AGENTS.md`, and a ticket report.
