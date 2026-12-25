# T-253 — Switch the ticket source to GitHub

Milestone ref: M-AUTOPILOT.37 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

**⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.** Alex runs this in a session, between shifts.

Blocked on: T-247, T-248, T-249, T-250, T-251, T-252 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-253-ticket-source-cutover

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - Docs/tickets/budget.json
  - Docs/milestones/MILESTONES_V1_6_MCP.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Read the import's dry run with Alex, then run it on this repository on Alex's say-so. Issues are not practical to remove.
  2. Spot-check counts against the folders, commit plan files for open tickets that have a `## Plan`, set `ticketSource` to `issues`, then delete the open ticket and gate files (`backlog/`, `queue/`, `in-progress/`, `blocked/`, open `gated/`).
  3. Run `scripts/start-shift.sh --dry-run` and confirm the picks match the last file-based pick.
  4. Replace milestone checklists for open work with a link to the GitHub milestone; keep the reasoning.

Out of scope: Deleting `done/`, `archive/`, `reports/` or `gated/resolved/`. Removing the files code path (file that after a week of shifts).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - open issue count equals open tickets plus open gates before deletion
  - closed issue count covers every file in `done/`
  - the dry-run shift picks from issues

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.37), the wrap-up
  files in `AGENTS.md`, and a ticket report.
