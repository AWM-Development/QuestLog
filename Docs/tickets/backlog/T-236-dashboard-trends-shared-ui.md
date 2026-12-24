# T-236 — Dashboard Trends view on the website's styling

Milestone ref: M-OBS.11 (`Docs/milestones/MILESTONES_V1_2_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Blocked on: T-235 — must be merged into develop first

Branch: feat/m-obs/t-236-dashboard-trends-shared-ui

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-052-shared-ui-convention-methodology.md
  - packages/ui/src/
  - apps/observability-dashboard/src/features/trends/
  - apps/observability-dashboard/src/index.css
  - .claude/rules/observability-dashboard.md
  - Docs/PATTERNS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Convert the Trends view to `@questlog/ui` and inline style objects: filter bar, stat and tier tiles, tables, legends. Chart colours stay as they are.
  2. Reduce `index.css` to the token import, global resets and what inline styles can't express.
  3. Drop the transition wording from the dashboard rules file (and its `.mdc` mirror) and the CSS-class note in `Docs/PATTERNS.md`.

Out of scope: Chart redesign. Layout changes. New features.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - no `className` for styling is left in `apps/observability-dashboard/src` (classes the chart library sets itself are fine)
  - `index.css` contains no component class rules
  - screenshots of the Trends view before and after are attached to the PR

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped for M-OBS.11 in `Docs/milestones/MILESTONES_V1_2_MCP.md`,
  Docs/implementation-notes.d/T-236.md written if any non-obvious decision was made,
  Docs/changelog.d/T-236.md written, morning report written.
