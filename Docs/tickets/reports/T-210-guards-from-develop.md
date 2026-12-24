# T-210 — Run CI guards from develop's copy

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-210-guards-from-develop
**Diff:** about 22 files changed
**Complexity tier:** S (from the ticket)
**Strategy-gate flag:** no (from the ticket)

## What shipped

Gate, scope, report, red-check and human-list now run the base branch's guard code against the PR's files. The must-approve list also covers the MCP contract tests and each `packages/*/package.json` scripts block, and the contract comparison reads constraints beside `anyOf`, `oneOf` and `$ref`.

## Test evidence

Red, before the implementation (`npx vitest run` in `packages/ci`):

```
 Test Files  3 failed | 6 passed (9)
      Tests  14 failed | 285 passed (299)
```

The contract cases, red before their fix: 4 `×` under "constraints beside anyOf, oneOf and $ref".

Green (`npx vitest run` in `packages/ci`, then `pnpm turbo lint typecheck build --force`):

```
 Test Files  10 passed (10)
      Tests  340 passed (340)
 Tasks:    22 successful, 22 total
```

```
 ✓ src/mcp-contract.test.ts (36 tests) 6ms
 ✓ src/run-guard.test.ts (10 tests) 1514ms
```

`actionlint` passes.

A PR that makes the gate guard always pass and ships a blocked ticket, in a scratch clone:

```
### old step (PR's own copy)
✅ Gate guard passed — no unresolved Gated on:/unmet Blocked on: found.
exit 0

### run-guard.sh gate
❌ Docs/tickets/queue/T-999-weaken.md: carries Blocked on: T-998 — no matching file under Docs/tickets/done/ yet
exit 1

### run-guard.sh human-list
factory-controls: packages/ci/src/gate-guard.ts (modified)
❌ This PR is on Alex's must-approve list. Alex clears it by adding the "alex-approved" label.
exit 1
```

Red-check run from a separate copy against this branch: `✅ Red-check passed.`

After review changes, red then green (`npx vitest run` in `packages/ci`):

```
      20 tests failing before the change (×)
      Tests  361 passed (361)
```

## Exit condition check

- Tests, typecheck, lint: above. Only `packages/ci` tests ran locally; the other packages' code is unchanged and no database was started.
- A PR that edits a guard to always pass still fails it: shown above, locally. The live proof has to wait for the first PR after this merges, because `develop` has no `scripts/ci-run.sh` yet and this PR's run falls back to its own copy, with a warning in the log.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. 0 retries. The composite action itself can only be exercised on GitHub.

CI time before, from three recent runs: ticket guards 18 to 26s, red-check 42 to 53s, human-list 19 to 20s. After: not measured yet; this PR's run shows it, including the fallback's install in the two guard-only jobs. Expected later: the guard-only jobs about the same, since one small install replaces the full one, and red-check some 10 to 15s longer for its second setup.

## Anything Alex must decide

`ci.yml` still does not run on a base-branch change to an open PR: limiting an `edited` run to that case would leave skipped checks on title edits, which count as passing. How to land a guard change (arguments, a new guard) is in `Docs/IMPLEMENTATION_NOTES.md` § T-210.
