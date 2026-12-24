# T-235 — Dashboard Board view on the website's styling

Milestone ref: M-OBS.11 (`Docs/milestones/MILESTONES_V1_2_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Blocked on: T-234 — must be merged into develop first

Branch: feat/m-obs/t-235-dashboard-board-shared-ui

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-052-shared-ui-convention-methodology.md
  - packages/ui/src/
  - apps/observability-dashboard/src/features/board/
  - apps/observability-dashboard/src/index.css
  - .claude/rules/observability-dashboard.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Convert the Board view to `@questlog/ui` and inline style objects, including anything T-167 or T-169 added if they have merged.
  2. Cards, tags and dependency chips use the shared `Card` and `Chip`, adding variants there as needed.
  3. `TicketModal` uses the shared `Modal`. Keep what it does today: Escape and backdrop click close it, focus stays inside, and closing returns focus to the card that opened it. Extend the shared `Modal` if it can't, with `apps/web`'s modals still passing.
  4. Delete the CSS rules nothing references any more. Keyframes and `::backdrop` may stay.

Out of scope: The Trends view. Layout changes. New features.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - no `className` is left in `apps/observability-dashboard/src/features/board/`
  - tests cover Escape, backdrop click and focus returning to the opening card
  - screenshots of the board and the ticket modal before and after are attached to the PR

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: Docs/implementation-notes.d/T-235.md written if any non-obvious decision was made,
  Docs/changelog.d/T-235.md written, morning report written.
