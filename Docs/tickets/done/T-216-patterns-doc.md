# T-216 — PATTERNS.md: what to copy for each kind of change

Milestone ref: M-AUTOPILOT.21 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: D

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-216-patterns-doc

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 5
  - .claude/rules/backend.md
  - .claude/rules/frontend.md
  - .claude/rules/mcp.md
  - .claude/rules/db.md
  - Docs/DEVELOPMENT_GUIDE.md
  - AGENTS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Create `Docs/PATTERNS.md`: a short lookup from "I need to build X" to "copy this file", covering services, routers, MCP tools, migrations, React features, shared components, hooks and tests.
  2. Link to real files. Paste no code, and don't repeat the rules files.
  3. Add it to the pointer map in `AGENTS.md`.

Out of scope: Changing any pattern. Editing the rules files.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - every linked path exists (paste the check)
  - the file is under 80 lines

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.21),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
