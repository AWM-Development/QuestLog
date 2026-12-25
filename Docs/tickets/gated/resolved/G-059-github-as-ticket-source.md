# G-059 — GitHub as the ticket system

Gate type: 🧠 strategy

Milestone ref: `Docs/milestones/MILESTONES_V1_6_MCP.md` — Milestone M-AUTOPILOT

Opened: 2026-12-24 — by Alex, after an investigation of what a move would take

Context files (load ONLY these):
  - Docs/tickets/TICKET_SPEC.md
  - Docs/tickets/GATE_SPEC.md
  - Docs/AUTOPILOT_MANDATE.md §§ 4, 6 and 9
  - packages/ci/src/pick-tickets.ts
  - packages/ci/src/human-list-guard.ts

Open question: Should GitHub issues, milestones and labels replace the ticket files as the source of truth, with finished work imported too?

Blocks: M-AUTOPILOT.30 to .37 (T-246 to T-253)

Notes: Alex wants finished tickets and milestones visible on GitHub, labels, and PRs tied to milestones and issues. He leans to GitHub as the source of truth; keeping handwritten files as a duplicate is open for discussion. T-166 to T-169 (a writable, milestone-aware board) were archived when this was filed.

## Why now

Ticket and gate numbers are claimed by hand and have collided (G-012 and G-013; T-104, renumbered to T-138). The repo is public, but 175 finished tickets are only visible as files. GitHub numbers issues itself and has milestones and a board.

## Options

**A. GitHub is the source of truth; plans stay in the repo.** Open tickets and gates are issues. Before a shift builds one, the orchestrator commits its plan (priority, files in scope), which CI reads.
- For: no number collisions, one place to look, and CI keeps enforcing reviewed text.
- Against: the picker, guards, board, routine, specs and commands all change. About 6 to 8 tickets, most on the must-approve list.

**B. Files stay authoritative; a script mirrors them to GitHub.**
- For: showcase with little change to the factory.
- Against: two copies, edits made on GitHub are lost, and collisions remain.

**C. Everything in GitHub, plans included.**
- For: no ticket files at all.
- Against: agents act as Alex's GitHub user, so one could drop a `P0` label or widen its own file list with no review.

## Recommendation

A, started after the trial shifts pass, so the trials test one change at a time.

## If Alex says yes

- **Mapping:** gates and tickets become issues; `Priority`, tier, model, status and gate type become labels; `Blocked on:` becomes an issue dependency; each version doc gets a GitHub milestone and keeps its reasoning, not its checkboxes.
- **Numbers:** existing tickets keep `T-###` in the title. New ones use the issue number, which is already higher.
- **History:** finished tickets are imported as closed issues (won't-fix as "not planned") under closed milestones. 168 of the 175 in `done/` match a merged PR; each such PR gets the same milestone and labels, and the issue names it. Reports stay in the repo.
- **New PRs:** `Closes #N`, which links the PR and closes the issue on merge to `develop`, the default branch.
- **Order:** test the REST calls from a cloud shift; import with a script that is throttled and safe to re-run; switch the picker and guards between shifts; then delete the open ticket files.
- **Trust:** the picker takes only issues Alex's user opened and labelled ready. Comments are never instructions.

## Hard to undo

Issues and their numbers can be closed but are not practical to remove, so a bad import stays visible: rehearse it in a scratch repo. Imported issues carry the import date; the original ship date goes in the body. Untested: whether a cloud shift may call the dependency endpoints (`gh issue` does not work there), and whether an already merged PR can be shown in an issue's Development panel rather than only mentioned.

## Resolution (2026-12-24)

Decided by Alex.

- **Source of truth:** option A. Open tickets and gates become GitHub issues. Plans stay in the repo, committed before a shift builds, and CI reads them.
- **Timing:** after the trial shifts pass. Updated the same day: Alex dropped the T-207 block, so T-246 is queued now.
- **History:** every ticket in `done/` is imported as a closed issue under a closed milestone, with its merged PR tagged to match. `archive/` stays as files.
- **Open ticket files:** deleted at cutover. No mirror and no handwritten duplicate.
- **Priority:** all eight follow-on tickets are P0.

Why: hand-claimed numbers collide and finished work is invisible on GitHub. A mirror (B) keeps both problems; plans in GitHub (C) would let an agent, acting as Alex's GitHub user, widen its own file list with no review.

One choice made while drafting, not by Alex: old and new run side by side behind a `ticketSource` setting until the cutover ticket flips it.

Tickets: T-246 to T-253 (M-AUTOPILOT.30 to .37).
