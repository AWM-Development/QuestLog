# T-244 — A second UI test run can still replace the first one's database

Milestone ref: M-BUG.19 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Blocked on: T-230 — must be merged into develop first

Branch: fix/m-bug/t-244-ui-test-run-lock

Context files (load ONLY these):
  - apps/web/e2e/seed.ts
  - apps/web/playwright.config.ts
  - apps/web/package.json (`test:ui`)
  - Docs/implementation-notes.d/T-230.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope: After T-230, a second `test:ui` in the same worktree stops only if the first run's API is already connected to the database. Started in the few seconds before that, it still replaces the database under the first run. Hold a lock from before the database is recreated until the run ends, and have a second run stop at once with a clear message. A crashed run must not leave the lock behind.

Out of scope: running two UI test runs side by side in one worktree.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a second `test:ui` started right after the first stops without touching the database, and the first passes
  - after killing a run midway, the next one starts normally

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.19), the wrap-up
  files in `AGENTS.md`, and a ticket report.
