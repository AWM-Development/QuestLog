# T-228 — The health check says which commit is running

Milestone ref: M-AUTOPILOT.27 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-218 — must be merged into develop first

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-228-health-reports-commit

Context files (load ONLY these):
  - apps/server/src/server.ts
  - apps/server/src/server.test.ts
  - apps/server/Dockerfile
  - fly.dev.toml
  - fly.prod.toml
  - packages/ci/src/watch-dev.ts
  - .github/workflows/smoke-test.yml
  - Docs/DEPLOY_SETUP_CHECKLIST.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. `/health` returns `commit` beside `status`, set when the image is built. Find out how Fly's GitHub deploys can pass the commit; if they can't, say so and propose the simplest alternative.
  2. The smoke test waits until the running commit is the one that was pushed, instead of passing against old code.
  3. `watch-dev.sh` can then report healthy.

Out of scope: Turning on Fly's automatic deploys (Alex only).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - tests cover the field present, and `unknown` when it isn't set
  - the smoke workflow's wait fails clearly when the commit never appears

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.27), the wrap-up
  files in `AGENTS.md`, and a ticket report.
