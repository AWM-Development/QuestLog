# T-262 — Removing a worktree also removes its stopped database

Milestone ref: M-BUG.23 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Self-filed: bug

Branch: fix/m-bug/t-262-reap-stopped-databases

Context files (load ONLY these):
  - scripts/reap-worktree.sh
  - packages/ci/src/repo-audit.test.ts (an example of a test that runs a script with stand-in commands)
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `scripts/reap-worktree.sh` tears down a worktree's Postgres stack only if `docker compose ps -q` lists something, and that lists running containers only. Implementers stop theirs when they finish, so the container, volume and network stay after the worktree is gone. On 2026-12-25 there were 27 stopped stacks and Docker had no network addresses left, so no new lane could start a database. Look for stopped containers too (`ps -aq`).

Out of scope: Clearing the stacks already left behind: Alex decides that.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test with a stand-in `docker` shows the teardown runs for a stopped stack, and doesn't when there is none

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.23), the wrap-up
  files in `AGENTS.md`, and a ticket report. This changes factory controls, so Alex merges the PR.
