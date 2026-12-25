# T-253 — Switch the ticket source to GitHub

Milestone ref: M-AUTOPILOT.37 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

**⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.** Alex runs this in a session, between shifts.

Blocked on: T-247, T-248, T-249, T-250, T-251, T-252, T-258 — must be merged into develop first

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

## Plan

**Goal:** GitHub becomes the one place tickets and gates live.

Run by the orchestrator with Alex present and no shift running or due. Steps marked **Alex** wait for his yes.

**Steps:**
  1. Check nothing is in flight: no open ticket PR, no claimed branch. Save the output of `scripts/start-shift.sh --dry-run` as the last file-based pick.
  2. Rehearse: in the private scratch repository Alex named in chat, run the import with `--write`, twice. It holds none of this repository's PRs, so tagging merged PRs can't be rehearsed there; read those writes in the dry run instead. The second run must plan no write. Look at one issue of each kind by eye.
  3. Run the dry run against this repository and read its totals and its no-milestone list with Alex. **Alex** says go: issues can't practically be removed.
  4. Run the import with `--write`. If it stops on a rate limit, run it again later; don't go on until a dry run plans no write.
  5. Never run the import again after step 6 merges: it makes GitHub match the files, so it would undo later edits and reopen closed issues.
     Check counts against the folders: open issues equal open tickets plus open gates; closed issues cover every file in `done/`. Spot-check five, including a won't-fix and a blocked one.
  6. In one PR: write `Docs/tickets/plans/T-###.md` for each open ticket with a `## Plan`; set `ticketSource` to `issues`; delete `queue/`, `backlog/`, `in-progress/`, `blocked/` and open `gated/` files; replace open milestone checklists with a link to the GitHub milestone. Before deleting, confirm every deleted file has an issue holding its text, and close the issue of any gate resolved since the import.
  7. **Alex** merges. Run `scripts/start-shift.sh --dry-run` and compare with step 1, `scripts/morning-facts.sh`, and the dashboard board.
  8. If the picks differ and the cause isn't plain, revert the PR: that restores the files and the setting, and the issues do no harm.

**Reuse map:**
  - import → `scripts/import-tickets.sh` (T-247)
  - checks → `scripts/start-shift.sh --dry-run`, `scripts/morning-facts.sh`

**New abstractions allowed:** none

**Files in scope:**
  - Docs/tickets/budget.json
  - Docs/tickets/plans/
  - Docs/tickets/queue/
  - Docs/tickets/backlog/
  - Docs/tickets/in-progress/
  - Docs/tickets/blocked/
  - Docs/tickets/gated/*.md
  - Docs/milestones/*.md
  - packages/core/src/usage-capture/budget-guard.test.ts
  - packages/ci/src/guard-utils.test.ts

**Tests:** the one test that pins the repo's own setting (`budget-guard.test.ts`, "reads the repo's own file") changes to `issues`. The case in `guard-utils.test.ts` that starts the gate guard gives it a branch name, as CI does: with issues the guard refuses to run without one. Everything else passes unedited.

**Risk:** escalate — factory controls and a public, lasting import. Alex approves both.

**Agent:** none — the orchestrator, with Alex.
