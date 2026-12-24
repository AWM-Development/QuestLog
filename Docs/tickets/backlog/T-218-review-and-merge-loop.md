# T-218 — REVIEW.md, a slimmer reviewer, and the fix and merge loop

Milestone ref: M-AUTOPILOT.23 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-209, T-216 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Branch: feat/m-autopilot/t-218-review-and-merge-loop

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 6
  - .claude/agents/reviewer.md
  - Docs/tickets/EXECUTOR_ROUTINE.md § Step 5
  - AGENTS.md
  - Docs/tickets/gated/resolved/G-029-ci-event-driven-triggers.md
  - Docs/PATTERNS.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Move the judgment rules from `.claude/agents/reviewer.md` into a root `REVIEW.md`. The agent keeps scope, reuse-map and test-quality checks, then merges.
  2. Write the loop: findings as PR comments, fixes answered with a commit, two rounds at most, then the orchestrator decides.
  3. Merge by squash only when CI is green on the exact commit reviewed, nothing blocks, and T-209 passes. Passing the reviewed commit to the merge call makes GitHub refuse if the branch moved.
  4. After a merge, watch the dev smoke test. If it fails, revert first, then file a bug.
  5. Replace "never merge a PR" in `AGENTS.md`; keep "never touch `main`". Note the change under G-029.

Out of scope: Turning merging on: it stays off until the two trial shifts pass.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `REVIEW.md` exists and no rule appears in both files
  - the merge step is a tested script that refuses on red CI, a moved commit, or a human-list match

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.23),
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
