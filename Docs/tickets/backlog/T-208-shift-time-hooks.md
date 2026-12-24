# T-208 — Hooks that enforce the shift's time limits

Milestone ref: M-AUTOPILOT.14 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-193 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-208-shift-time-hooks

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 3
  - .claude/settings.json
  - .claude/rules/scripts.md
  - packages/ci/src/guard-utils.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. `PreToolUse` hook that reads `tmp/shift.json`: denies new agent launches after minute 85, and code edits after minute 105 except the handoff note and shift record.
  2. Deny new agent launches when T-193's budget check reports the cap is reached.
  3. With no `tmp/shift.json`, do nothing: daytime sessions are unaffected. An unreadable file during a shift denies.
  4. Never more than 3 lanes: deny a launch that would exceed the configured count.

Out of scope: The budget calculation (T-193). The shift loop (T-220).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests pipe real hook payloads through the script at minutes 84, 86, 104 and 106 and assert allow or deny
  - tests cover no shift file, a corrupt file, and the budget cap reached

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.14),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
