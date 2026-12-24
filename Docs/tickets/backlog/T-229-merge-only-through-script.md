# T-229 — Agents merge only through the merge script

Milestone ref: M-AUTOPILOT.28 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-218, T-220 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-229-merge-only-through-script

Context files (load ONLY these):
  - .claude/hooks/deny-approval-label.sh
  - packages/ci/src/deny-approval-label.test.ts
  - .claude/settings.json
  - scripts/merge-pr.sh
  - AGENTS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. A hook that refuses agent tool calls that merge a PR or push to `develop` or `main` any other way than `scripts/merge-pr.sh`.
  2. Copy the approval-label hook's shape and tests. State its limits in a comment.

Out of scope: Changing the merge script. Limiting what Alex runs in his own terminal.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests pipe each refused form (gh, REST, GraphQL, git push, GitHub tools) and each allowed one, including the script itself

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.28), the wrap-up
  files in `AGENTS.md`, and a ticket report.
