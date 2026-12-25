# T-254 — Labels on the chat and session screens match what they show

Milestone ref: M-BUG.20 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: bug

Blocked on: T-242 — must be merged into develop first

Branch: fix/m-bug/t-254-chat-and-session-screen-labels

Context files (load ONLY these):
  - apps/web/e2e/page-checks.ts
  - apps/web/e2e/campaigns.e2e.ts
  - apps/web/e2e/seed.ts
  - apps/web/src/features/session-log/components/editor/SessionEmptyState.tsx
  - apps/web/src/layouts/Rail.tsx

Mockup: none

Runner: claude-code

Model: sonnet

Scope: The review of T-242 (#394) ran the accessibility checker on the chat, session list, session editor and docked panel. It reported `label-content-name-mismatch` (a control's spoken name leaves out its visible text) and `aria-prohibited-attr` (a label on an element that can't carry one). Find each one, fix it, and extend the UI tests' accessibility check to those screens. The context files are likely places, not a confirmed list.
  Also give the rail's icons the `--text-primary` hover colour that `Docs/DESIGN_SYSTEM.md` § 7 now describes and `Rail.tsx` lacks.

Out of scope: Layout, copy or feature changes on these screens, beyond the rail's hover colour.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `pnpm --filter @questlog/web test:ui` covers the chat, session list and session editor with an empty baseline
  - neither rule is reported on those screens
  - a component test covers the rail icons' hover colour

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.20), the wrap-up
  files in `AGENTS.md`, and a ticket report.
