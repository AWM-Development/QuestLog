# T-221 — Shift record and emailed morning report

Milestone ref: M-AUTOPILOT.26 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-220 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-221-shift-record-and-morning-email

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 10
  - Docs/tickets/EXECUTOR_ROUTINE.md
  - .claude/commands/morning-review.md
  - .claude/commands/lineup.md
  - Docs/tickets/COMMANDS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Define the shift record: one file per shift with tickets, minutes, spend against cap, reverts and unfinished work.
  2. Write the report routine's instructions in the mandate's section 10 order. If there is no record, it says so and reports what the repo shows.
  3. The address stays out of the repo.

Out of scope: Creating the routine or connecting email (Alex only).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a sample report built from a fixture record, and one with no record, are pasted in the ticket report
  - `git grep` finds no personal email address in the changed files

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.26),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
