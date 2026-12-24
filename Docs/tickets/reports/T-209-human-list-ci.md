# T-209 — Enforce Alex's must-approve list in CI

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-209-human-list-ci
**Diff:** 14 files changed, about +880/-4 lines
**Complexity tier:** M (from the ticket)
**Strategy-gate flag:** no (from the ticket)

## What shipped

A `Human List` workflow that fails a PR into `develop` matching mandate section 6 until it has the `alex-approved` label, and a PreToolUse hook that denies agents adding or creating that label.

## Test evidence

Red, before the implementation (`npx vitest run src/human-list-guard.test.ts src/deny-approval-label.test.ts`):

```
 Test Files  2 failed (2)
      Tests  49 failed (49)
```

The 49 are the hook tests; the guard test file failed to load because its module did not exist.

Green (`pnpm turbo lint typecheck test --filter=@questlog/ci --force`):

```
 Test Files  8 passed (8)
      Tests  209 passed (209)

 Tasks:    3 successful, 3 total
```

The two new test files alone:

```
 ✓ src/human-list-guard.test.ts (59 tests) 2385ms
   ✓ CLI against a real git repo > catches a protected file moved elsewhere and a removed tool, then clears on the label  2378ms
 ✓ src/deny-approval-label.test.ts (49 tests) 2742ms
 Test Files  2 passed (2)
      Tests  108 passed (108)
```

`pnpm turbo lint typecheck` (all packages): 18 successful. `pnpm build`: 4 successful. `actionlint` on the new workflow: clean. Only `packages/ci` tests were run; no other package's code changed.

After review fixes, red then green (`npx vitest run` in `packages/ci`, with `origin/develop` merged in):

```
 Test Files  3 failed | 5 passed (8)
      Tests  40 failed | 217 passed (257)

 Test Files  8 passed (8)
      Tests  257 passed (257)
```

Replaying the last 60 first-parent `develop` commits (at 7f213b23), ignoring the P0 rule: 7 held before the fixes, 6 after.

After the approval-run fix, red then green:

```
      Tests  13 failed | 270 passed (283)

      Tests  283 passed (283)
```

## Exit condition check

- Tests, typecheck, lint: above.
- One case per list item, additive migration, foreign key `ON DELETE`, clean PR: `human-list-guard.test.ts`.
- Label clears the guard: the "approval and scope" tests and the real-git CLI test.
- Hook denials and allowed forms: `deny-approval-label.test.ts`, which pipes payloads into the script.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One retry: `environment_setup` (macOS bash 3.2 misparses a quoted heredoc inside `$(...)`; the hook now uses `read -d ''`). Usage/cost capture was skipped.

## Anything Alex must decide

- Approving: add the label while the PR has no conflicts. After any later push, remove it and add it again.
- This PR is on its own list, so it needs the `alex-approved` label (which has to be created first) once the new check runs.
- To make the check block merges, mark "Human-list guard" as required on `develop` in repo settings.
- "Shift or budget scripts" and "budget config" do not exist yet; the guard matches them by name under `scripts/`, the repo root and `Docs/`.
