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

## Plan

**Goal:** One command shows, and later performs, the move of every ticket and gate onto GitHub.

**Steps:**
  1. Failing tests first — new `packages/ci/src/import-tickets.test.ts`: small fixture folders in a temp directory and a fake API object that records calls. Never call the network.
  2. New `packages/ci/src/import-tickets.ts`, in two parts: `planImport(files, state)`, a pure function returning the ordered list of writes still needed, and a runner that prints them (the default) or performs them. `state` is what GitHub already has: issues, labels, milestones, dependencies and merged PRs. Re-running and resuming after a rate limit are both just planning again from fresh state.
  3. What each file becomes:
     - Title `T-### — <title>` or `G-### — <title>`; body is the file's text without its `# ` line. Folders: `queue`, `backlog`, `in-progress`, `blocked`, `done`, and `gated` but not `gated/resolved`.
     - Labels: `priority:`, `tier:`, `model:` from the fields. Take only the known leading value (`P0`, `sonnet`): seven files carry prose after it, and a model that isn't `sonnet` or `haiku` gets no label. `gate:design` or `gate:strategy` for gates.
     - Status: `queue` and dependency-only `backlog` → `status:ready`; anything with `Gated on:` → `status:gated`; `blocked` → `status:blocked`; `in-progress` → `status:in-progress`; `done` → none, closed. A gate gets no status label.
     - Milestone: the `MILESTONES_*` doc its `Milestone ref:` names, titled by version (`v1.6`; `Bugs` for `MILESTONES_BUGS`). About 14 files name none: import them without one and list them in the output. Close a milestone only when every issue in it is closed.
     - Done: closed as completed, or as not planned when the title ends `WON'T FIX`. Append the ship date and `Shipped in #<pr>` where a merged PR matches; add that PR's milestone and labels.
     - `Blocked on:` → an issue dependency, after every issue exists.
  4. Labels on a PR are added, never replaced. Refuse to write any label outside the five kinds; `alex-approved` must be impossible.
  5. Wrap any `@name` that is outside code in backticks, so the import notifies nobody. Eight files have one (`@questlog`, `@modelcontextprotocol`).
  6. Create in ticket-number order. Wait at least a second between writes, honour `retry-after`, and stop cleanly on a limit with the count done and left. Expect roughly 800 writes; GitHub's limit on creating content is per minute and per hour, so say in the output that it may take more than one run.
  7. Writing needs both `--write` and `--repo owner/name`; `--write` alone is refused, and `--repo` alone is a dry run against that repository. Every read and write goes to the `--repo` one: `listIssueTickets`, `listBlockers` and `listPulls` call `repos/{owner}/{repo}`, which `gh` fills from `GH_REPO`, so set that before the first call. Otherwise a second rehearsal run would read this repository and create everything again. New `scripts/import-tickets.sh` as the entry point. Run the dry run here and put its totals in the report. Don't run `--write` anywhere: the orchestrator rehearses in the scratch repository Alex named (T-253). Say plainly in the report that it was not run.

**Reuse map:**
  - merged PR for a ticket → `listPulls`, `ticketOf` in `packages/ci/src/pulls.ts`
  - existing issues, label kinds → `listIssueTickets`, `LABEL_KINDS` in `packages/ci/src/issues.ts` (T-248 edits that file at the same time: import it, don't change it)
  - priority and blockers in a file → `ticketPriority` in `guard-utils.ts`; `parseBlockedOn`, `parseGatedOn` in `gate-guard.ts`
  - dry-run script shape → `packages/ci/src/fold-changelog.ts`; wrapper → `scripts/probe-issues.sh`

**New abstractions allowed:** `packages/ci/src/import-tickets.ts`, `scripts/import-tickets.sh`

**Files in scope:**
  - packages/ci/src/import-tickets.ts
  - packages/ci/src/import-tickets.test.ts
  - scripts/import-tickets.sh
  - knip.jsonc

**Tests:** the exit conditions, plus: a run cut off halfway leaves a second run only the rest; `--write` without `--repo` writes nothing; with `--repo`, a fake `gh` on `PATH` sees that `GH_REPO` on every read and write; a bare `@name` is wrapped and one in code isn't; a dependency-only backlog ticket is `status:ready`. All fail before and pass after.

**Risk:** escalate — factory controls (`packages/ci/`), so Alex approves the merge. Nothing is written to GitHub by this ticket.

**Agent:** Sonnet
