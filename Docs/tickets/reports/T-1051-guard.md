# T-1051 — Require human review for Codex control files

**Outcome:** Ready for independent review and Alex's approval

**Branch:** feat/m-codex-pilot/t-1051-guard

**Diff:** 6 files changed, +214/-19 lines

**Complexity tier:** M

**Strategy-gate flag:** no

## What shipped

Three patterns in `FACTORY_PATHS` bring repository Codex controls under the existing human review procedure. [Mandate § 6](../../AUTOPILOT_MANDATE.md#prs-that-wait-for-alex) covers future executable helpers. This change installs no controls.

## Test evidence

`pnpm --filter @questlog/ci exec vitest run src/human-list-guard.test.ts` before and after the guard change

```text
 FAIL  src/human-list-guard.test.ts > CLI against a real git repo > reports each Codex control added by a rename
 FAIL  src/human-list-guard.test.ts > CLI against a real git repo > reports each Codex control deleted by a rename
AssertionError: expected +0 to be 1 // Object.is equality
      Tests  53 failed | 349 passed (402)

   ✓ CLI against a real git repo > reports each Codex control added by a rename  1883ms
   ✓ CLI against a real git repo > reports each Codex control deleted by a rename  1754ms
      Tests  402 passed (402)
```

Synthetic approval checks with verbose output

```text
 ✓ src/human-list-guard.test.ts > factory controls rule > waits for Alex on sample/pkg/.codex/config.toml 1ms
 ✓ src/human-list-guard.test.ts > approval and scope > is cleared by the approval label, still reporting sample/pkg/.codex/config.toml 14ms
 ✓ src/human-list-guard.test.ts > approval and scope > waits for fresh approval of sample/pkg/.codex/config.toml after the head moves 6ms
 ✓ src/human-list-guard.test.ts > the code the merge and approval guards load > is all on the must-approve list 3010ms
```

After refactoring, the guard, merge script and both Claude deny hooks ran together.

```text
 ✓ src/deny-approval-label.test.ts (54 tests) 11881ms
 ✓ src/human-list-guard.test.ts (402 tests) 21318ms
 ✓ src/merge-pr.test.ts (64 tests) 22988ms
 ✓ src/deny-direct-merge.test.ts (212 tests) 86899ms
 Test Files  4 passed (4)
      Tests  732 passed (732)
```

Workspace checks

```text
$ pnpm lint
 Tasks:    9 successful, 9 total
$ pnpm typecheck
 Tasks:    9 successful, 9 total
$ pnpm build
 Tasks:    3 successful, 3 total
$ pnpm test
@questlog/server:test: TypeError: socket.destroySoon is not a function
@questlog/server:test:       Tests  369 passed (369)
@questlog/server:test:      Errors  3 errors
$ pnpm run test --concurrency=2 --continue
@questlog/ci:test: AssertionError: expected 1 to be +0 // Object.is equality
@questlog/ci:test:  ❯ src/lane-databases.test.ts:474:27
@questlog/ci:test:       Tests  2 failed | 1983 passed (1985)
@questlog/server:test:       Tests  369 passed (369)
```

[Linux CI on 1b9a4cb0](https://github.com/AWM-Development/QuestLog/actions/runs/53157093468/job/164609057521) passed all 4,102 tests across eight tasks. Locally the server teardown errors cleared on rerun. Two pruned-worktree cases in [#848](https://github.com/AWM-Development/QuestLog/issues/848) also failed on unchanged `develop` at `8ccfd1e3`.

```text
      Tests  1985 passed (1985)
 Tasks:    8 successful, 8 total
```

## Exit condition check

- Each root and nested fixture must wait on addition, modification and deletion, including mixed case and files standing in for directories. Two disposable Git histories check the exact protected path and status for every move in and out.
- Existing Claude settings, agents, the implementer exception, hooks, commands, skills and instruction files keep their results. Near matches and ordinary source remain clear.
- Checked names in OpenAI's [configuration](https://developers.openai.com/codex/config-basic/), [hooks](https://developers.openai.com/codex/hooks/), [agents](https://developers.openai.com/codex/subagents/), [skills](https://developers.openai.com/codex/skills/) and [instruction](https://developers.openai.com/codex/guides/agents-md/) guides. Only synthetic controls and approval events were exercised. No live label or client setup changed.

## Reviewer verdict

Pending: reviewed on the PR

A fresh Codex reviewer subagent will review the exact head of [PR #1079](https://github.com/AWM-Development/QuestLog/pull/1079) under the existing reviewer procedure for this run.

## Efficiency notes

The existing normalizer, path matcher, approval fixtures and Git helpers covered the change. Docker's default address pool was full, so the test project used a local Compose subnet override.

**Retry log:** 2 environment_setup retries, for database provisioning and the full suite after server teardown errors.

## Anything Alex must decide

Alex's approval is required under § 6. Dependent pilot work waits for this protection to land.
