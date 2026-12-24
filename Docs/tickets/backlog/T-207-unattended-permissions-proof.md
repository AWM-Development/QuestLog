# T-207 — Prove merging, commenting, email and built-in commands work unattended

Milestone ref: M-AUTOPILOT.13 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

**⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.** Alex runs this in a cloud session.

Blocked on: T-204 — must be merged into develop first

Complexity tier: D

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-207-unattended-permissions-proof

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md §§ 6 and 8 (item 6)

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Write a short checklist Alex runs in a cloud session: open, comment on and merge a throwaway PR; send the report email to himself; call `/simplify`, `/code-review` and `/security-review` from a subagent.
  2. Record what worked, what prompted, and the fallback for each failure in the mandate's section 6 table.

Out of scope: Changing permission settings.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - every row of the section 6 table is marked confirmed or has a fallback

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.13),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
