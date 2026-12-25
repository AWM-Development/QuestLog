# T-259 — The local MCP server starts from any path

Milestone ref: M-BUG.22 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: bug

Branch: fix/m-bug/t-259-mcp-stdio-entry-check

Context files (load ONLY these):
  - apps/mcp-stdio/src/main.ts (the last lines)
  - packages/ci/src/guard-utils.ts (`isEntryPoint`, for comparison; product code can't import it)
  - apps/mcp-stdio/scripts/build.mjs

Mockup: none

Runner: claude-code

Model: sonnet

Scope: `main.ts` starts the server only if `import.meta.url` equals `file://` plus the script path. A path with a space is percent-encoded in one and not the other, and a symlinked path is resolved in one and not the other, so the server would exit without starting or saying why. Found by reading, in the review of T-237 (#408): reproduce it first. If it doesn't reproduce, close this as won't-fix with the evidence.

Out of scope: The same check in `packages/core` and `packages/observability` command-line files, unless one of them is shown to fail the same way for Alex.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test starts the built bundle from a path with a space, and through a symlink, and gets an `initialize` answer from both

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md (M-BUG.22), the wrap-up
  files in `AGENTS.md`, and a ticket report.
