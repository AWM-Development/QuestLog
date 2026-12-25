# T-260 — CI warns when a feature branch names no ticket

Milestone ref: M-AUTOPILOT.40 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-260-warn-branch-without-ticket

Context files (load ONLY these):
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/scope-guard.test.ts
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: CI finds a PR's plan by the ticket number in its branch name. A `feat/` branch with no number passes without saying that no plan was checked. Warn on the PR, naming the branch and the expected form (`feat/<milestone>/t-###-<slug>`). Alex chose a warning over a failure on 2026-12-25, so these branches can still merge.

Out of scope: Failing the check. Branches of any other kind, which carry plans, gates and bookkeeping. The existing failure for a branch that looks like it mistyped a number. The must-approve list.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a `feat/` branch with no ticket number passes with one warning, shown on the PR as an annotation
  - a `feat/` branch with a number, and `chore/`, `tickets/` and `gates/` branches, give no such warning
  - the same holds for `ticketSource` `files` and `issues`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.40), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** Alex can see on a PR that no plan was checked, without the PR being held up.

**Steps:**
  1. Failing tests first — `packages/ci/src/scope-guard.test.ts`, one per case in the exit conditions.
  2. `packages/ci/src/scope-guard.ts`: when the branch starts with `feat/` and `BRANCH_TICKET_RE` finds no number, push one line to the result's existing `warnings`. `ok` doesn't change.
  3. `printResult` in the same file: when `GITHUB_ACTIONS` is `true`, print that warning as a `::warning::` line so GitHub shows it on the PR. The branch name comes from the PR's author: escape `%`, `\r` and `\n` as GitHub's workflow commands require, so it can't add a command of its own.

**Reuse map:**
  - the warning list and its printing → `warnings` and `printResult` in `scope-guard.ts`
  - annotation form → the `::warning::` line in `.github/actions/checkout-guard-base/run-guard.sh`

**New abstractions allowed:** none

**Files in scope:**
  - packages/ci/src/scope-guard.ts
  - packages/ci/src/scope-guard.test.ts

**Tests:** step 1's cases, and a branch name holding `%0A::error::`, printed escaped. All fail before and pass after, except those that expect no warning. Existing tests pass unedited.

**Risk:** escalate — factory controls (`packages/ci/`), so Alex approves the merge.

**Agent:** Sonnet
