# T-243 — Stat-block numbers too large for the database give a raw error

Milestone ref: M-BUG.18 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Blocked on: T-175 — must be merged into develop first

Branch: fix/m-bug/t-243-stat-block-number-limits

Context files (load ONLY these):
  - packages/shared/src/validators/entity.ts (`statNumber`, `statBlockFields`)
  - packages/shared/src/validators/encounter.ts (how it caps a number)
  - packages/mcp/src/tools/create-entity.test.ts and packages/mcp/src/tools/update-entity.test.ts
  - packages/mcp/src/contract/tools.snapshot.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope: T-175's integer fields have no upper limit, so `xp: 3000000000` passes validation and `create_entity` returns a raw "Failed query" error; `update_entity` previews it and only the confirm fails. Cap them at what a Postgres `integer` holds (2,147,483,647), so the tool rejects the value up front and names the field. Run `contract:update`: the limits show in the published schema.

Out of scope: tighter game-rule limits, such as ability scores up to 30.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test per tool: a number over the limit is rejected before any database call, and the limit itself is accepted

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.18), the wrap-up
  files in `AGENTS.md`, and a ticket report.
