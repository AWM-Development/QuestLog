# T-234 — Dashboard shell and Log view on the website's styling

Milestone ref: M-OBS.11 (`Docs/milestones/MILESTONES_V1_2_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Blocked on: T-233 — must be merged into develop first

Branch: feat/m-obs/t-234-dashboard-shell-and-log-shared-ui

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-052-shared-ui-convention-methodology.md
  - packages/ui/src/
  - apps/observability-dashboard/src/App.tsx
  - apps/observability-dashboard/src/components/ChromeHeader.tsx
  - apps/observability-dashboard/src/features/log/
  - apps/observability-dashboard/src/index.css
  - .claude/rules/observability-dashboard.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Convert the header, page shell and Log view to `@questlog/ui` and inline style objects. Where the dashboard and `apps/web` differ (button, tag, card, type sizes), `apps/web` wins.
  2. Status colours the website has no variant for (success, error, warning, info badges) become `Chip` variants in `packages/ui`, built from the existing tokens. An empty/loading/error state component goes there too.
  3. Hover works the way `Button` and `Card` already do it.
  4. Delete the CSS rules nothing references any more.

Out of scope: The Board and Trends views. Layout changes. New features.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - no `className` is left in `ChromeHeader.tsx` or `apps/observability-dashboard/src/features/log/`
  - tests that asserted class names assert roles or ARIA state instead (the active log filter has `aria-pressed="true"`)
  - screenshots of the Log view before and after are attached to the PR

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: Docs/implementation-notes.d/T-234.md written if any non-obvious decision was made,
  Docs/changelog.d/T-234.md written, morning report written.
