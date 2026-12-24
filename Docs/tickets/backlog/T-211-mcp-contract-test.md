# T-211 — MCP contract test for stdio and HTTP

Milestone ref: M-AUTOPILOT.17 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-174 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-211-mcp-contract-test

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 7
  - packages/mcp/src/server.ts
  - packages/mcp/src/test-helpers.ts
  - apps/server/src/routes/mcp-http.routes.test.ts
  - apps/mcp-stdio/src/main.ts
  - packages/shared/src/testing/mcp-verification.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Snapshot every tool's name, description and input schema as served over stdio and over HTTP.
  2. Removing or renaming a tool, or adding a required input, fails with a message naming the tool. New tools and new optional inputs pass once the snapshot is updated.
  3. Derive `EXPECTED_TOOLS` from the snapshot so there is one list.

Out of scope: Changing any tool.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests prove removal, rename and a new required input each fail, and that a new tool and a new optional input do not count as breaking
  - stdio and HTTP serve identical contracts

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.17),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
