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
