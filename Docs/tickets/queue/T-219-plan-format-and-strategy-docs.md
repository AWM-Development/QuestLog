# T-219 — Ticket plan format, Haiku option and one-page strategy docs

Milestone ref: M-AUTOPILOT.24 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: D

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-219-plan-format-and-strategy-docs

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md §§ 2, 4 and 9
  - Docs/tickets/TICKET_SPEC.md
  - Docs/tickets/GATE_SPEC.md
  - .claude/skills/ticket-writer/SKILL.md
  - .claude/skills/ungate/SKILL.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. `TICKET_SPEC.md`: `Model:` may be Sonnet or Haiku, with the mandate's rule for Haiku. Add the plan sections.
  2. `GATE_SPEC.md`: the one-page strategy doc sections, and a rank. There is no limit on how many can wait: they are the feature backlog.
  3. `/ungate` takes the highest-ranked doc, or the one Alex names, instead of the oldest.
  4. Update `ticket-writer` to match.

Out of scope: Rewriting existing tickets or gates.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - no rule in these files says Sonnet is the only model, or that gates resolve oldest first
  - one existing ticket and one existing gate are shown in the new format in the report

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.24),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
