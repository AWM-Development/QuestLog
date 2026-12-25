# T-240 — Five MCP tools publish an empty input schema

Milestone ref: M-BUG.14 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Self-filed: bug

Branch: fix/m-bug/t-240-tools-publish-empty-input-schema

Context files (load ONLY these):
  - packages/shared/src/validators/mcp.ts (`IngestTextInput`, `CorrectLoreInput`, `EncounterUtilityInput`)
  - packages/shared/src/validators/entity.ts (`EntityUpdateInput`, `GetEntityInput`)
  - packages/mcp/src/tools/update-entity.ts
  - packages/mcp/src/tools/encounter.ts
  - packages/mcp/src/contract/snapshot.ts
  - packages/mcp/src/contract/contract.test.ts
  - .claude/rules/mcp.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `update_entity`, `get_entity`, `ingest_text`, `correct_lore` and `encounter` list `inputSchema` with `properties: {}`, so the calling model learns their arguments only from prose. The MCP SDK publishes a schema only for a plain Zod object (`normalizeObjectSchema` in its `server/zod-compat.js`); four of these validators end in `.refine()` and `encounter`'s is a discriminated union. Input is still validated correctly when a tool is called.
  - Make all five publish their real fields, types and required list.
  - Keep every rule they enforce today ("exactly one of", "at least one of", the per-action fields), with an error the model can act on.
  - Add a check that fails when a tool that takes input publishes no properties. `help` and `list_campaigns` take none.

Out of scope: renaming or changing any input, tool descriptions beyond what the published schema makes redundant, upgrading Zod or the MCP SDK.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `tools.snapshot.json` lists real properties for the five tools, on stdio and HTTP
  - a test per tool shows an input that breaks its cross-field rule is still rejected
  - the new check fails if one of the five goes back to its old form

The contract guard may read newly published required fields as a breaking change. They are already enforced, so nothing that works today stops working, but say so on the PR: Alex decides it.

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.14), the wrap-up
  files in `AGENTS.md`, and a ticket report.
