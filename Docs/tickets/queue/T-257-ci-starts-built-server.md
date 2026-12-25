# T-257 — CI starts the built server

Milestone ref: M-AUTOPILOT.38 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Self-filed: cleanup

Branch: feat/m-autopilot/t-257-ci-starts-built-server

Context files (load ONLY these):
  - .github/workflows/ci.yml (the job that builds and tests)
  - apps/server/scripts/build.mjs
  - apps/server/src/main.ts
  - .claude/rules/scripts.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: CI builds `apps/server/dist/main.js` but never runs it, so a bundle that exits at startup is only noticed when dev deploys. The review of T-251 (#405) caught one by hand. After the test databases are provisioned, start the built server against one of them, wait for `/health` to answer, then stop it. Fail if it exits early or doesn't answer in time, and print its output. The same script must run locally.

Out of scope: Building the Docker image. Testing anything beyond startup and `/health`. Changing how command-line files detect that they are the entry point.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - the check passes on `develop`
  - it fails, showing the server's output, for a bundle that exits 0 at startup and for one that never listens

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.38), the wrap-up
  files in `AGENTS.md`, and a ticket report. This changes CI, so Alex merges the PR.
