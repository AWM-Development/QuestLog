# T-245 — CI runs the UI tests and keeps the screenshots

Milestone ref: M-WEB.5 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P2

Branch: feat/m-web/t-245-ui-screenshots-from-ci

Context files (load ONLY these):
  - .github/workflows/ci.yml
  - .github/actions/provision-test-databases/action.yml
  - apps/web/e2e/seed.ts
  - apps/web/playwright.config.ts
  - apps/web/package.json
  - Docs/implementation-notes.d/T-206.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: UI tickets must attach screenshots to their PR, but a cloud session can't upload images to GitHub, so #380 has none. CI doesn't run `test:ui` either.
  - On a PR that changes `apps/web`, the shared styles or the workflow file that defines this job, run `test:ui` in CI and upload `apps/web/screenshots/` as a workflow artifact, on failure too.
  - Keep it a separate job, so other PRs don't pay for a browser install.
  - Say in the ticket spec or `REVIEW.md` that this artifact meets the screenshot requirement.
This changes CI, so Alex merges it.

Out of scope: comparing screenshots between runs, posting images in PR comments.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - on its own PR, the job passes and the artifact holds the three Sources page screenshots
  - a PR that touches only `Docs/` skips the job

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-WEB.5), the wrap-up
  files in `AGENTS.md`, and a ticket report.
