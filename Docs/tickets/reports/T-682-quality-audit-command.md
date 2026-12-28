# T-682 — /quality-audit: audit the codebase and file what it finds

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-682-quality-audit-command
**Diff:** 5 files, documentation and a command file only
**Complexity tier:** not set on the issue
**Strategy-gate flag:** yes

## What shipped

`/quality-audit [--dry-run] [--since <sha>]` and its row in `COMMANDS.md`.

## Test evidence

No automated test covers a command file; the trial below is the check. On the branch (`pnpm lint`, `pnpm typecheck`, `pnpm build`, all replayed from turbo's cache, as no package changed):

```
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
  Time:    117ms >>> FULL TURBO
lint=0
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
  Time:    93ms >>> FULL TURBO
tc=0
 Tasks:    4 successful, 4 total
Cached:    4 cached, 4 total
  Time:    90ms >>> FULL TURBO
build=0
```

`pnpm --filter @questlog/ci test`:

```
 ✓ src/red-check-guard.test.ts (13 tests) 17ms
 ✓ src/pr-readiness.test.ts (47 tests) 16ms
 ✓ src/report-guard.test.ts (24 tests) 7ms
 Test Files  36 passed (36)
      Tests  1428 passed (1428)
```

### Trial

A throwaway local branch, never pushed, with two commits on top of the command: `inventoryService.addItem` throwing a plain `Error` (`f2e8348d`), and `.claude/rules/backend.md` naming `packages/core/src/db/campaign-fixtures.ts`, which doesn't exist (`11236de2`). Run as `--dry-run --since b820d8fe`, with `find-flaky-tests.sh --runs 1` and `measure-performance.sh --only search`. The session followed the command file by hand.

First run:

~~~~markdown
# Quality audit 2026-12-28 (dry run)

Range: b820d8fe0ef9e0950e802a998d49dfafe164c2f0 .. 11236de20b3bffb7caa53cf270f5bb059309c8fe

## Findings, by value

| # | Check | Finding | Draft |
|---|---|---|---|
| 1 | Patterns, Simplify | `addItem` throws a plain `Error` for a negative quantity; `/simplify` would make it a `ValidationError`. The schema already requires at least 1, and the branch has no test. | `issues/inventory-quantity-guard.md` |
| 2 | Patterns | `.claude/rules/backend.md` names `packages/core/src/db/campaign-fixtures.ts` and `seedCampaignFixture`; neither exists. | `issues/backend-rule-missing-fixtures-file.md` |

Simplify: ran on `packages/core`, as a single pass (no agent tool in this session).
Flaky tests: 1 run, 3455 tests, 0 flaky, 2 broken, 0 crashes.
Performance (search only): meaning 8.4 ms median / 10.6 ms p95; keyword 62.7 / 72.9; combined 63.1 / 76.2. No comparison: this is the first saved result from this kind of machine.

## Skipped

- The 2 broken tests, both in `packages/observability/src/cli.test.ts` ("repo-root .env (T-182)"): covered by #754. The file passed 13 of 13 when run alone.
- `IMPLEMENTATION_NOTES.md` citations in three rules files: old citations, not stale.
- Plain `Error` in services the range didn't change.
- T-132 areas the range didn't touch (ticket pipeline, schema).

## Didn't finish

Nothing. Trial limits: flaky tests `--runs 1` (one run can't show flakiness), performance `--only search` (tests and build not measured).
~~~~

Drafts it wrote:

~~~~markdown
# T-<N> — `addItem` rejects a negative quantity with a plain `Error`

Labels: status:ready, priority:P2, tier:S, model:sonnet

Milestone ref: M-AUTOPILOT (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Self-filed: cleanup

Found by: quality-audit

Branch: feat/m-autopilot/t-<N>-inventory-quantity-guard

Context files (load ONLY these):
  - packages/core/src/services/inventory.service.ts
  - packages/core/src/services/inventory.service.test.ts
  - packages/shared/src/validators/inventory.ts
  - .claude/rules/backend.md

Mockup: none

Runner: claude-code

Scope: `inventoryService.addItem` throws `new Error("quantity cannot be negative")`. Services throw the types in `packages/core/src/lib/errors.ts`. The shared schema already requires a quantity of at least 1, so either remove the guard, or throw `ValidationError` for anything below 1, with a test.

Out of scope: plain `Error` in other services.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `addItem` has no plain `Error`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: the wrap-up files in `AGENTS.md`, and a ticket report.

---

# T-<N> — The backend rules name a fixtures file that doesn't exist

Labels: status:ready, priority:P2, tier:D, model:haiku

Milestone ref: M-AUTOPILOT (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: D

Strategy-gate flag: no

Self-filed: cleanup

Found by: quality-audit

Branch: feat/m-autopilot/t-<N>-backend-rule-fixtures

Context files (load ONLY these):
  - .claude/rules/backend.md

Mockup: none

Runner: claude-code

Scope: `.claude/rules/backend.md` tells service tests to use `seedCampaignFixture` from `packages/core/src/db/campaign-fixtures.ts`. Neither the file nor the function exists. Remove the line, and copy the change to `.cursor/rules/backend.mdc`.

Out of scope: writing the helper.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `grep -r campaign-fixtures .claude/rules .cursor/rules` finds nothing

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: the wrap-up files in `AGENTS.md`, and a ticket report.
~~~~

Second run, straight after:

~~~~markdown
# Quality audit 2026-12-28, second run (dry run)

Range: b820d8fe0ef9e0950e802a998d49dfafe164c2f0 .. 11236de20b3bffb7caa53cf270f5bb059309c8fe

## Findings, by value

Nothing new to file.

Simplify: ran on `packages/core`, as a single pass (no agent tool in this session).
Flaky tests: 1 run, 3455 tests, 0 flaky, 0 broken, 0 crashes.
Performance (search only): meaning 8.7 ms median / 12.4 ms p95; keyword 62.6 / 76.1; combined 65.7 / 85.5. No comparison: no result is saved under `Docs/tickets/reports/`.

## Skipped

- Plain `Error` in `addItem` (Patterns, Simplify): already drafted, `issues/inventory-quantity-guard.md`.
- Missing fixtures file named in `.claude/rules/backend.md` (Patterns): already drafted, `issues/backend-rule-missing-fixtures-file.md`.
- `IMPLEMENTATION_NOTES.md` citations in three rules files: old citations, not stale.
- Plain `Error` in services the range didn't change.

## Didn't finish

Nothing. Trial limits: flaky tests `--runs 1`, performance `--only search`.
~~~~

`git status --porcelain --untracked-files=all` on the trial branch after both runs:

```
?? tmp/quality-audit/issues/backend-rule-missing-fixtures-file.md
?? tmp/quality-audit/issues/inventory-quantity-guard.md
?? tmp/quality-audit/quality-audit-2026-12-28-2.json
?? tmp/quality-audit/quality-audit-2026-12-28-2.md
?? tmp/quality-audit/quality-audit-2026-12-28.json
?? tmp/quality-audit/quality-audit-2026-12-28.md
?? tmp/quality-audit/simplify-packages-core.diff
```

## Exit condition check

- Tests, typecheck, lint: above. The trial also ran the whole suite twice on the planted tree: 3455 tests, 2 broken the first time (`cli.test.ts`, #754), 0 the second.
- Both planted cases reported: findings 1 and 2 of the first run. No issue was opened for them.
- No source file changed: the `git status` above lists only files under `tmp/`.
- Second run files nothing twice: both findings are under "Skipped".

Not exercised by the trial: a real run (opening issues, the record PR, moving `DRIFT_AUDIT_STATE.md`), `--compare`, `--tests-from`, a range that changes more than one directory, and the flaky and speed scripts at full length.

Changed in the command after the trial: it creates `tmp/quality-audit/` before saving a diff, leaves `tmp/` out of the unchanged-checkout check, and limits the T-132 areas to what the range touched.

## After review

The review of `06beace6` found 3 blocking problems and 6 notes; all 9 are fixed in the command. The trial above ran the text before these changes and was not repeated. The changed git lines were run in a throwaway repository under `tmp/`, mostly by filling the command file's own lines in: the shell starts in another checkout with uncommitted work, a stand-in for `/simplify` adds a file, and a second run and a dirty leftover meet the worktree.

```
$ git status --porcelain   (checkout, before)
 M packages/core/a.ts
?? untracked.txt

== setup
$ mkdir -p scratch-other/tmp/quality-audit/issues && echo '*' > scratch-other/tmp/quality-audit/.gitignore
$ git -C scratch-other worktree add --detach --lock --reason "quality-audit running" scratch/tmp/worktrees/quality-audit accfdff
Preparing worktree (detached HEAD accfdff)
HEAD is now at accfdff end

== packages/core
$ git -C scratch/tmp/worktrees/quality-audit restore --source=acc8653 --staged --worktree -- packages/core
$ git -C scratch/tmp/worktrees/quality-audit commit -qm audit-base
$ git -C scratch/tmp/worktrees/quality-audit restore --source=accfdff --staged --worktree -- packages/core
M	packages/core/a.ts
   (stand-in for /simplify: edits a.ts, adds helper.ts)
$ git -C scratch/tmp/worktrees/quality-audit add -N . && git -C scratch/tmp/worktrees/quality-audit diff accfdff > scratch-other/tmp/quality-audit/simplify-packages-core.diff
diff --git a/packages/core/a.ts b/packages/core/a.ts
-a = 1
-b = 2
+import { h } from "./helper";
+b = h
diff --git a/packages/core/helper.ts b/packages/core/helper.ts
+h = 2
$ git -C scratch/tmp/worktrees/quality-audit reset -q --hard accfdff && git -C scratch/tmp/worktrees/quality-audit clean -qfd

== packages/new
$ git -C scratch/tmp/worktrees/quality-audit restore --source=acc8653 --staged --worktree -- packages/new
$ git -C scratch/tmp/worktrees/quality-audit commit -qm audit-base
$ git -C scratch/tmp/worktrees/quality-audit restore --source=accfdff --staged --worktree -- packages/new
A	packages/new/n.ts
$ git -C scratch/tmp/worktrees/quality-audit add -N . && git -C scratch/tmp/worktrees/quality-audit diff accfdff > scratch-other/tmp/quality-audit/simplify-packages-new.diff
   (empty diff)
$ git -C scratch/tmp/worktrees/quality-audit reset -q --hard accfdff && git -C scratch/tmp/worktrees/quality-audit clean -qfd

== packages/gone
$ git -C scratch/tmp/worktrees/quality-audit restore --source=acc8653 --staged --worktree -- packages/gone
$ git -C scratch/tmp/worktrees/quality-audit commit -qm audit-base
$ git -C scratch/tmp/worktrees/quality-audit restore --source=accfdff --staged --worktree -- packages/gone
D	packages/gone/g.ts
$ git -C scratch/tmp/worktrees/quality-audit add -N . && git -C scratch/tmp/worktrees/quality-audit diff accfdff > scratch-other/tmp/quality-audit/simplify-packages-gone.diff
   (empty diff)
$ git -C scratch/tmp/worktrees/quality-audit reset -q --hard accfdff && git -C scratch/tmp/worktrees/quality-audit clean -qfd

== a second run while this one holds the worktree (clean)
reap-worktree: 'scratch/tmp/worktrees/quality-audit' is locked: quality-audit running, nothing removed

== a leftover with uncommitted changes
reap-worktree: 'scratch/tmp/worktrees/quality-audit' has uncommitted changes — refusing (pass --force to override)
$ worktree add, again
Preparing worktree (detached HEAD accfdff)
fatal: 'scratch/tmp/worktrees/quality-audit' already exists
left.txt still there: work

== section 8
$ git -C scratch/tmp/worktrees/quality-audit reset -q --hard && git -C scratch/tmp/worktrees/quality-audit clean -qfd
$ git -C scratch-other worktree unlock scratch/tmp/worktrees/quality-audit
reap-worktree: removed 'scratch/tmp/worktrees/quality-audit'
$ git status --porcelain   (checkout, after)
 M packages/core/a.ts
?? untracked.txt
same as before
$ git add -A --dry-run
add 'packages/core/a.ts'
add 'untracked.txt'
$ ls -A <out>
.gitignore
issues
simplify-packages-core.diff
simplify-packages-gone.diff
simplify-packages-new.diff

== the record worktree
$ git -C scratch-other worktree add --no-track -b chore/quality-audit-2026-12-28-0649 scratch/tmp/worktrees/quality-audit-record origin/develop
Preparing worktree (new branch 'chore/quality-audit-2026-12-28-0649')
HEAD is now at accfdff end
$ git -C scratch/tmp/worktrees/quality-audit-record push origin HEAD:refs/heads/chore/quality-audit-2026-12-28-0649
To scratch/origin.git
 * [new branch]      HEAD -> chore/quality-audit-2026-12-28-0649
reap-worktree: removed 'scratch/tmp/worktrees/quality-audit-record'
remote:   chore/quality-audit-2026-12-28-0649
remote:   develop
```

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

`/simplify` ran as a single pass (no agent tool). In the second run its one edit was repeated by hand, not by invoking it again. **Retry log:** 0 retries.

## Anything Alex must decide

A finding closed as `not_planned` can be filed again by a later run: the ticket skips only open tickets and Known drift. Skipping closed won't-fix findings too would be a small change to the command.
