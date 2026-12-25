# T-249 — CI guards judge PRs by committed plan files

Milestone ref: M-AUTOPILOT.33 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-248 — must be merged into develop first

Complexity tier: L

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-249-guards-read-plan-files

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/gate-guard.ts
  - packages/ci/src/human-list-guard.ts
  - packages/ci/src/report-guard.ts
  - packages/ci/src/plan-scope.ts
  - packages/ci/src/merge-pr.ts

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, the scope check reads `Docs/tickets/plans/T-###.md` from the base branch, so a PR cannot widen its own scope.
  2. A ticket branch with no plan file on the base fails the scope check and is on the must-approve list.
  3. The gate check reads the gate and blocker state from issues for the PR's own ticket.
  4. `Docs/tickets/plans/` joins the must-approve paths for any PR that changes code alongside a plan.
  5. With `files`, every guard behaves as before.
  6. The must-approve check runs only on open PRs, so labelling merged ones in T-253 starts no runs.

Out of scope: Removing the file-based checks. Widening or narrowing the must-approve list beyond the above.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - existing guard tests pass unedited
  - with `issues`, a PR editing its own plan to add a file still fails scope
  - an issue lookup that fails makes the check fail

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.33), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** Once tickets live on GitHub, CI still holds every PR to a plan that was agreed before the work began.

**Steps:**
  1. Failing tests first, new cases only, in `scope-guard.test.ts`, `gate-guard.test.ts` and `human-list-guard.test.ts`.
  2. Each guard's `realDeps` reads the setting with `ticketConfigAt(repoRoot, baseRef)`, from the base branch and never the PR. In `files` mode every code path is today's.
  3. `packages/ci/src/scope-guard.ts`, `issues` mode: `findPlan` looks only at `planPath(id)` on the base branch. A branch that names a ticket and has no plan there fails. A PR's own plan file is not one of its always-allowed files, so editing it fails scope.
  4. `packages/ci/src/gate-guard.ts`, `issues` mode: take the head branch as a second argument, find that ticket's issue with `listIssueTickets`, and fail if it is missing, labelled `status:gated`, or has an open blocker from `listBlockers`. A branch with no ticket number passes. An error reading GitHub fails the check.
  5. `packages/ci/src/human-list-guard.ts`, `issues` mode, as `factory-controls` matches: a ticket branch with no plan on the base; and a PR that changes anything under `Docs/tickets/plans/` along with any file that isn't `.md` under `Docs/`. The head branch is already in `HEAD_REF`.
  6. Wiring: `scripts/ci-run.sh` and `scripts/ci-gate-guard.sh` pass `HEAD_BRANCH` to the gate guard. In `.github/workflows/ci.yml` the gate step gets `HEAD_BRANCH`, `GH_TOKEN` and `GH_REPO`, and the `ticket-guards` job gets `contents: read` and `issues: read`. Pass branch names through `env`, as the scope step does.
  7. `.github/workflows/human-list.yml`: run the job only while the PR is open (`github.event.pull_request.state == 'open'`). T-253 labels about 170 merged PRs, and each label would otherwise start a full run. Also drop that file's `PR_TITLE` line, unused since #400 (`ci.yml` has its own, still used).

**Reuse map:**
  - setting and plan path → `ticketConfigAt`, `planPath` from T-248, in `packages/ci/src/issues.ts`
  - plan parsing → `parseFilesInScope`; reading at a ref → `readFileAtRef`
  - ticket number from a branch → `BRANCH_TICKET_RE` in `scope-guard.ts`; export it rather than write another
  - token and env wiring → the step in `human-list.yml`

**New abstractions allowed:** none

**Files in scope:**
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/scope-guard.test.ts
  - packages/ci/src/gate-guard.ts
  - packages/ci/src/gate-guard.test.ts
  - packages/ci/src/human-list-guard.ts
  - packages/ci/src/human-list-guard.test.ts
  - packages/ci/src/run-guard.test.ts
  - scripts/ci-run.sh
  - scripts/ci-gate-guard.sh
  - .github/workflows/ci.yml
  - .github/workflows/human-list.yml

**Tests:** the exit conditions, plus: no plan on the base fails scope and is held for Alex; a gated issue and an open blocker each fail the gate check; a docs-only plans PR is not held. All fail before and pass after. Every existing guard test passes unedited.

**Risk:** escalate — factory controls, so Alex approves the merge.

**Agent:** Sonnet
