# T-238 — `borrow_entity` drops a monster's stat block

Milestone ref: M-BUG.15 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: bug

Blocked on: T-175 — must be merged into develop first

Branch: fix/m-bug/t-238-borrow-entity-stat-block

Context files (load ONLY these):
  - packages/mcp/src/tools/borrow-entity.ts
  - packages/mcp/src/tools/borrow-entity.test.ts
  - packages/shared/src/validators/entity.ts (T-175's stat-block fields)
  - packages/mcp/src/content/tool-descriptions.ts (`BORROW_ENTITY_DESCRIPTION`)

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `borrow_entity` copies name, type, description and dmNotes, so a monster borrowed into another campaign arrives without the stat-block columns T-175 added. Copy those too, and say so in the tool's description. Take the field list from T-175's validator, not a second hand-written one.

Out of scope: copying `linkedEntityId`, `parentEntityId`, inventory, sessions or lore, which the tool leaves out on purpose (G-033).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test: borrowing a monster with every stat-block field gives a copy with the same values, and changing the copy leaves the original alone
  - a test: borrowing an npc without a stat block leaves those fields `null`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.15), the wrap-up
  files in `AGENTS.md`, and a ticket report.
