# T-231 — A confirm token only works for the tool that issued it

Milestone ref: M-BUG.13 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Branch: fix/m-bug/t-231-confirm-token-tool-check

Context files (load ONLY these):
  - packages/core/src/services/write-request.service.ts
  - packages/core/src/services/write-request.service.test.ts
  - packages/mcp/src/tools/confirm-generate-encounter.ts
  - .claude/rules/mcp.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Confirming with a token from a different tool returns a clear error naming the right tool. Today it fails with a confusing one and saves nothing.

Out of scope: Changing any tool's inputs or outputs.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test passes a `log_session` token to `confirm_generate_encounter` and checks the error, and that nothing was saved

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.13), the wrap-up
  files in `AGENTS.md`, and a ticket report.
