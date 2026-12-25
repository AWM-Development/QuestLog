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

## Plan

**Goal:** `help` tells Alex which QuestLog release a connector is running.

**Steps:**
  1. Failing tests first — `packages/mcp/src/tools/help.test.ts`. Change the T-033 test "help tool returns the same onboarding text": the text starts with `client.getInstructions()` and ends with `\n\nQuestLog version <version>`. Add one asserting `client.getServerVersion()?.version` is the same value. Read the expected version from the root `package.json` with `readFileSync`, not through the new module.
  2. Add `packages/mcp/src/version.ts`: `import { version } from "../../../package.json"`, re-exported as `QUESTLOG_VERSION`. Use the named import, so esbuild inlines only the version and not the whole file.
  3. `packages/mcp/src/tools/help.ts` returns the onboarding text, a blank line, then `QuestLog version ${QUESTLOG_VERSION}`.
  4. `packages/mcp/src/server.ts`: `version: QUESTLOG_VERSION` in place of `"0.0.0"`.
  5. Run both builds in the exit condition, then grep each `dist/main.js` for the version and confirm that `"scripts"` from the root file was not inlined. Paste both results in the report.

**Reuse map:**
  - version source → root `package.json` (`resolveJsonModule` is already on; checked under `tsx` on 2026-12-25)
  - test client → `connectedClient` in `packages/mcp/src/test-helpers.ts`, as the file already uses it

**New abstractions allowed:** `packages/mcp/src/version.ts` (`QUESTLOG_VERSION`)

**Files in scope:**
  - packages/mcp/src/version.ts
  - packages/mcp/src/server.ts
  - packages/mcp/src/tools/help.ts
  - packages/mcp/src/tools/help.test.ts

**Tests:** the two in step 1 fail before (no version line; `0.0.0`) and pass after. The contract test passes with no snapshot change.

**Risk:** routine

**Agent:** Sonnet
