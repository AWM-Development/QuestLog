# T-242 — Readable text on every web screen

Milestone ref: M-WEB.4 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Blocked on: T-230 — must be merged into develop first

Branch: feat/m-web/t-242-readable-text-everywhere

Context files (load ONLY these):
  - Docs/DESIGN_SYSTEM.md (the contrast ratios, and the rule that `--text-muted` and `--text-dim` are for decorative text only)
  - packages/shared/src/styles/design-tokens.css
  - apps/web/src/index.css
  - apps/web/src/components/styles.ts
  - apps/web/src/components/feedback/Alert.tsx
  - every other file `grep -rlE "text-(muted|dim)" apps/web/src` lists
  - apps/web/e2e/sources.e2e.ts and apps/web/e2e/seed.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope: Text a person needs to read uses `--text-muted` or `--text-dim`, which are too faint (about 3:1 and 1.7:1). T-230 fixed the Sources page's own text.
  - Go through each use. Text that carries information or labels a control moves to `--text-secondary`. Purely decorative marks and disabled states stay. List each one kept, and why, in the PR.
  - Fix the shared styles first (`styles.ts`, `Alert`, `Button`, `FormField`): they also cover the Sources page's duplicate prompt, import error and load-failure states.
  - Check `--text-secondary` at 4.5:1 on the four background tokens in the base theme and every campaign theme. If a theme fails, report it; don't pick a new colour.
  - Extend the UI tests' accessibility check to the campaign list and to the Sources page's error state.

Out of scope: changing a token's value, the observability dashboard (T-233 to T-236 restyle it), and any feature work on the chat and session-log screens.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `pnpm --filter @questlog/web test:ui` passes with an empty baseline on every page it covers
  - a test checks the `--text-secondary` contrast for every theme and background

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-WEB.4), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** Text on every web screen is readable, whatever the campaign theme.

**Steps:**
  1. Failing test first — new `apps/web/src/contrast.test.ts`: read `packages/shared/src/styles/design-tokens.css` and `apps/web/src/index.css` from disk, and for the base theme and each `.theme-*` class check `--text-secondary` is at least 4.5:1 on `--bg-void`, `--bg-surface`, `--bg-elevated` and `--bg-focal` (a theme inherits a token it doesn't set). These all pass today, lowest 4.59 (modern on `--bg-focal`), so prove the test works by breaking a value once. `--bg-focal-hover` isn't one of the four; two themes fall to about 4.0 on it, which goes in your report and the implementation note, not the test.
  2. Extend the UI tests: move `signIn`, the network guard and the axe check out of `sources.e2e.ts` into `apps/web/e2e/page-checks.ts`, then cover the campaign list (`/`, see `router.tsx` for the path) in `campaigns.e2e.ts` and the Sources page's load-failure state (fulfil `source.list` with a 500) in `sources.e2e.ts`. Expect these to fail before step 3. Keep every baseline empty.
  3. Change `--text-muted` and `--text-dim` to `--text-secondary` wherever the text says something or labels a control: shared styles first (`styles.ts`, `Alert.tsx`, `FormField.tsx`), then `layouts/`, `features/campaigns/`, `features/session-log/`, `features/agent-chat/`. Placeholders are text to read. Icon buttons are controls. Keep the faint tokens only for purely decorative marks and disabled states. Colours only: no layout, copy or logic changes.
  4. In the PR, list every use you kept and why, from a final `grep -rnE "text-(muted|dim)" apps/web/src`.
  5. In `Docs/DESIGN_SYSTEM.md`, correct the lines that tell a reader to use the faint tokens for labels, nav items, timestamps or chips, so the doc agrees with its own contrast rule. Leave token values alone.

**Reuse map:**
  - accessibility check, sign-in and network guard → `apps/web/e2e/sources.e2e.ts` (move, don't copy)
  - seeded data → `apps/web/e2e/seed.ts`
  - replacement colour → `buttonAction` and `pageSubtitle` in `apps/web/src/components/styles.ts`

**New abstractions allowed:** `apps/web/e2e/page-checks.ts`; a contrast-ratio helper local to `contrast.test.ts`

**Files in scope:**
  - apps/web/src/contrast.test.ts
  - apps/web/src/index.css
  - apps/web/src/components/**
  - apps/web/src/layouts/**
  - apps/web/src/features/**
  - apps/web/e2e/**
  - Docs/DESIGN_SYSTEM.md

**Tests:** `pnpm --filter @questlog/web test:ui` fails on the campaign list and the error state before step 3 and passes after with empty baselines. Component tests stay green; change one only if it asserts a faint token.

**Risk:** routine

**Agent:** Sonnet
