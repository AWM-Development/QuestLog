# T-203 — Cloud environment setup script, timed

Milestone ref: M-AUTOPILOT.9 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-192 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-203-cloud-setup-script

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 8 (item 1)
  - .claude/hooks/session-db-remote.sh
  - scripts/executor-env-preflight.sh
  - scripts/hook-timing.sh
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. `scripts/cloud-setup.sh`: installs apt packages, builds pgvector and installs Playwright's Chromium, running independent installs in parallel. Move the logic out of `session-db-remote.sh`; do not copy it.
  2. `session-db-remote.sh` keeps only what must run each session (start Postgres, migrate) and calls the setup script when its output is missing.
  3. Print the seconds taken per part and in total.
  4. Document in `Docs/tickets/EXECUTOR_ROUTINE.md` that Alex pastes a one-line call to this script into the cloud environment's setup field, then runs T-192's re-test.

Out of scope: Running the re-test or changing the cloud environment (Alex only). Choosing Playwright tests (T-206).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test runs the script with stubbed installers on `PATH` and asserts the timing lines, and that a failed part exits non-zero and names the part
  - a second run with everything present installs nothing
  - deferred: total under five minutes on a fresh cloud environment, confirmed by Alex's re-test

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.9),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
