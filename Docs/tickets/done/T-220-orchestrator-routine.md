# T-220 — Orchestrator routine and agents

Milestone ref: M-AUTOPILOT.25 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-193, T-204, T-205, T-208, T-218, T-219 — must be merged into develop first

Complexity tier: L

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-220-orchestrator-routine

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md §§ 2, 3, 4 and 9
  - Docs/tickets/EXECUTOR_ROUTINE.md
  - AGENTS.md
  - Docs/tickets/COMMANDS.md
  - .claude/commands/executor.md
  - .claude/commands/promote-execute.md
  - .claude/agents/reviewer.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Rewrite `Docs/tickets/EXECUTOR_ROUTINE.md` as the night-shift loop in mandate section 3. It should end up much shorter: delete prose that a hook or guard now enforces.
  2. Add implementer and orchestrator agent definitions under `.claude/agents/`.
  3. Ticket choice skips any ticket that shares a file in scope with one in flight, and allows one migration ticket at a time (was T-194).
  4. Self-filed tickets are P1 or P2, never P0, and at most one in four per shift (was T-199).
  5. Resume rule: draft PR at pickup, push at each green checkpoint, handoff note in the PR body.

Out of scope: Scheduling the routine (Alex only). Turning merging on.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a dry run against the real queue prints the tickets it would pick, the overlap skips and the plans, and changes nothing (paste output)
  - `Docs/tickets/EXECUTOR_ROUTINE.md` is under half its current length

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.25),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
