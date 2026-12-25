# T-256 — `get_entity` says `exact` skips archived entities

Milestone ref: M-BUG.21 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: bug

Branch: fix/m-bug/t-256-get-entity-exact-archived

Context files (load ONLY these):
  - packages/mcp/src/content/tool-descriptions.ts (`GET_ENTITY_DESCRIPTION`)
  - packages/mcp/src/content/tool-descriptions.test.ts
  - .claude/rules/mcp.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: The description recommends `exact: true` to check that a name is free before creating an entity. An archived entity isn't found unless `includeArchived: true` is passed too, so the check can say a name is free when an archived entity has it. Say so in the description, and to offer unarchiving instead of creating a second one. Then `pnpm --filter @questlog/mcp contract:update`. Found in the review of T-188 (#403). Also drop the comment in `packages/core/src/services/entity.service.ts` that repeats `Docs/implementation-notes.d/T-188.md`.

Out of scope: Changing what `exact` or `includeArchived` do. Any other tool.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a description test asserts that the `exact` guidance names `includeArchived`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.21), the wrap-up
  files in `AGENTS.md`, and a ticket report.
