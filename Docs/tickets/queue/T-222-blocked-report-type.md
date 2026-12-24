# T-222 — Blocked reports are stored as shipped

Milestone ref: Ongoing bug reports (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Branch: fix/m-bug/t-222-blocked-report-type

Context files (load ONLY these):
  - packages/observability/src/cli.ts
  - packages/observability/src/cli.test.ts
  - Docs/tickets/BLOCKED_TEMPLATE.md
  - Docs/tickets/REPORT_TEMPLATE.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `inferReportType` looks for `**Outcome:** blocked`, but `BLOCKED_TEMPLATE.md`
  has no Outcome line and marks a report with `— BLOCKED` in its title. A blocked
  report that follows the template is stored as `shipped`. It also looks for
  `wont_fix`, while `TICKET_SPEC.md` tells agents to write `won't-fix`. Recognise
  what the templates actually produce.

Out of scope: Changing the templates, or re-ingesting old reports.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests feed a report built from each template and assert blocked, won't-fix and shipped

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
