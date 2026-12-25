# T-247 — Import tickets, gates and history into GitHub issues

Milestone ref: M-AUTOPILOT.31 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-246 — must be merged into develop first

Complexity tier: L

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-247-ticket-import-script

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - Docs/tickets/TICKET_SPEC.md
  - Docs/tickets/GATE_SPEC.md
  - packages/ci/src/issues.ts
  - packages/ci/src/pulls.ts
  - packages/ci/src/fold-changelog.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. A script that creates labels (priority, tier, model, status, gate type), one GitHub milestone per version doc, an issue per open ticket and open gate, and a closed issue per file in `done/` (`WON'T FIX` closes as not planned) under its milestone.
  2. `Blocked on:` becomes an issue dependency. Where a finished ticket matches a merged PR, the PR gets the same milestone and labels and the issue names it. The body of a finished issue records the original ship date.
  3. Safe to re-run: an existing issue with the same `T-###` or `G-###` title is updated, never duplicated. Writes are throttled and resume after a rate limit.
  4. Dry run is the default and prints every planned write. Writing needs an explicit flag and an explicit `owner/repo`.

Out of scope: `archive/` tickets (they stay as files). Running the import on this repository (T-253). Deleting any file. Importing reports.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - against a fake API, a second run over the same fixtures makes no create call
  - a dry run makes no write call
  - fixtures for open, done, won't-fix, blocked and gate files each produce the expected calls
  - the ticket report records a rehearsal in a scratch repository, or says plainly it was not run

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.31), the wrap-up
  files in `AGENTS.md`, and a ticket report.
