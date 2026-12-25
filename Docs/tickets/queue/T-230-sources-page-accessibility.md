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

## Plan

**Goal:** Everything on the Sources page is readable, and a screen reader announces each source's status.

**Steps:**
  1. Empty `KNOWN_A11Y_VIOLATIONS` first and run `test:ui`: it must fail with the eight findings. — `apps/web/e2e/sources.e2e.ts`
  2. Change the faint text on this page from `--text-muted` to `--text-secondary`: the import date, the file-type hint, the document count, both suggested-entities lines, and the "No sources yet" line that the seeded run doesn't show. Leave the token's value alone. — `apps/web/src/features/sources/components/library/SourceListItem.tsx`, `apps/web/src/features/sources/components/library/SuggestedEntities.tsx`, `apps/web/src/features/sources/components/import/FileDropZone.tsx`, `apps/web/src/features/sources/pages/SourcesPage.tsx`
  3. Give the status dot `role="img"` beside its `aria-label`. — `SourceListItem.tsx`
  4. Suggested-entities copy: first line "Characters, places and factions found in your sources." Second line "Suggestions aren't available on this page yet." — `SuggestedEntities.tsx`
  5. Baseline entries become `{ rule, target, html }`, and a finding is known only when all three match (axe gives `node.html`). An entry that matches nothing fails the run too. Leave the list empty. — `apps/web/e2e/sources.e2e.ts`
  6. A second run must not take the first one's database: drop `WITH (FORCE)`, so Postgres refuses while the first run's API is connected, and the second run stops before changing anything. — `apps/web/e2e/seed.ts`
  7. List where else `--text-muted` is used in the PR body, one line per file. Change none of it.

**Reuse map:**
  - readable text colour → "or click to browse" in `apps/web/src/features/sources/components/import/FileDropZone.tsx`
  - component test for the dot → `apps/web/src/features/sources/components/library/SourceList.test.tsx`

**New abstractions allowed:** none

**Files in scope:**
  - apps/web/e2e/sources.e2e.ts
  - apps/web/e2e/seed.ts
  - apps/web/src/features/sources/components/library/SourceListItem.tsx
  - apps/web/src/features/sources/components/library/SuggestedEntities.tsx
  - apps/web/src/features/sources/components/library/SourceList.test.tsx
  - apps/web/src/features/sources/components/import/FileDropZone.tsx
  - apps/web/src/features/sources/pages/SourcesPage.tsx

**Tests:** `test:ui` fails with an empty baseline before and passes after. Then show, without committing it: a made-up baseline entry fails the run; a real finding with different `html` fails it; and a second `test:ui` started while the first is running fails at the drop while the first still passes. `SourceList.test.tsx` finds the dot by role and name.

Screenshots can't be uploaded to a PR from a cloud session. Leave `apps/web/screenshots/` in the worktree, say so in the PR, and give the paths in your report.

**Risk:** routine

**Agent:** Sonnet
