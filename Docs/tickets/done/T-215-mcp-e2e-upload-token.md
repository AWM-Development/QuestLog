# T-215 — Fix the MCP end-to-end test's upload call

Milestone ref: M-AUTOPILOT.20 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-215-mcp-e2e-upload-token

Context files (load ONLY these):
  - apps/mcp-stdio/src/query-lore.e2e.test.ts
  - apps/server/src/search.e2e.test.ts

Mockup: none

Runner: claude-code

Model: haiku

Scope:
  1. Send a bearer token on the upload call, the way `apps/server/src/search.e2e.test.ts` does with `createAccessToken`. The E2E Release Check on `main` has been failing here with 401.

Out of scope: Any other change to the test.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `pnpm --filter @questlog/mcp-stdio test:e2e` passes against the real Voyage API (paste output)

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.20),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
