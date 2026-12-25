# T-237 — help reports the running QuestLog version

Milestone ref: M-REMOTE.6 (`Docs/milestones/MILESTONES_V1_1_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P0

Branch: feat/m-remote/t-237-help-reports-version

Context files (load ONLY these):
  - packages/mcp/src/tools/help.ts
  - packages/mcp/src/tools/help.test.ts
  - packages/mcp/src/server.ts (the `McpServer` constructor, which reports `version: "0.0.0"`)
  - packages/mcp/src/content/onboarding-instructions.ts (the shared text; read only)
  - package.json (root; its `version` is the release version)
  - tsconfig.base.json (`resolveJsonModule` is already on)
  - packages/mcp/tsconfig.json
  - apps/server/scripts/build.mjs and apps/mcp-stdio/scripts/build.mjs (both bundle `packages/mcp` with esbuild)
  - .claude/rules/mcp.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  `help` returns only the onboarding text, so there is no way to tell which
  release a connector is running.

  1. Read the version from the root `package.json` in one place in
     `packages/mcp/src`. A JSON import is the suggested way, since esbuild
     inlines it into both bundles; no version literal anywhere.
  2. `help` returns the onboarding text unchanged, followed by a blank line
     and `QuestLog version <version>`.
  3. The `McpServer` constructor reports the same value in place of `0.0.0`.
  4. Update the existing T-033 test that asserts `help`'s output equals the
     server `instructions`: it now starts with them and ends with the version
     line.

Out of scope:
  - Commit hash, environment name, or a what's-new list (only the version was
    asked for).
  - No change to the `instructions` field or `ONBOARDING_INSTRUCTIONS`.
  - No change to `/health`, the version-bump process, or the `0.0.0` in
    workspace package.json files.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a test calling `help` asserts the text starts with the server
    `instructions` and ends with `QuestLog version <root package.json version>`,
    with the expected value read from that file rather than hardcoded
  - a test asserts the client's `getServerVersion().version` equals the same value
  - `pnpm --filter @questlog/server build` and
    `pnpm --filter @questlog/mcp-stdio build` both succeed

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_1_MCP.md
  (M-REMOTE.6 is already ticked; leave it),
  Docs/implementation-notes.d/T-237.md written if any non-obvious decision was made,
  Docs/changelog.d/T-237.md written, morning report written.
