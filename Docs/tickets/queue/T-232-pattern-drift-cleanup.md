# T-232 — Clean up the known drift in PATTERNS.md

Milestone ref: M-AUTOPILOT.29 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P2

Branch: feat/m-autopilot/t-232-pattern-drift-cleanup

Context files (load ONLY these):
  - Docs/PATTERNS.md § Known drift
  - knip-baseline.json
  - Docs/tickets/reports/T-136-dead-code-detection-tooling.md
  - packages/mcp/src/content/tool-descriptions.ts
  - packages/mcp/src/test-helpers.ts
  - apps/web/src/features/sources/api.ts
  - apps/server/src/routers/import.ts
  - apps/server/src/routers/source.ts
  - .claude/rules/frontend.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Work through the Known drift list, one commit each: apply the first form, then remove the line.
  2. The `archive_entity` and `unarchive_entity` descriptions must tell the model to summarize before confirming, as the MCP rules require.
  3. Moving router logic into services is a refactor: behaviour and API stay the same.
  4. **Added 2026-12-24:** remove the unused code listed in `knip-baseline.json`. The groups, and how sure we are of each, are in the T-136 report. Start with the ones marked high. Leave the agent-chat and session-log code alone.
  5. **Added 2026-12-25:** the "does not make a real network call" test in `packages/core/src/services/llm.service.test.ts` only checks that a mock is a mock. Make it fail if the service ignores the client it was given, or delete it (found reviewing #398).

Out of scope: New patterns. Anything not listed above.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - the Known drift section is empty or lists only items with a stated reason to wait
  - `knip-baseline.json` has no entry the T-136 report marks as high confidence

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.29), the wrap-up
  files in `AGENTS.md`, and a ticket report.
