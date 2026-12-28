# T-683 — The codebase is audited every Sunday morning

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-683-sunday-audit-routine
**Diff:** 7 files, Markdown only
**Complexity tier:** not set on the issue
**Strategy-gate flag:** yes

## What shipped

`Docs/tickets/QUALITY_ROUTINE.md`, which a scheduled session follows to run `/quality-audit` on Sunday mornings within limits and have its record PR reviewed and merged. The mandate describes the routine, its prompt and the rules for fixing findings; `COMMANDS.md` and `TICKET_SPEC.md` match. The schedule itself is not created.

## Test evidence

Markdown only, so no new test. `pnpm lint`, `pnpm typecheck` and `pnpm --filter @questlog/ci test`; the full suite is left to CI.

```
 Tasks:    10 successful, 10 total    (lint)
 Tasks:    10 successful, 10 total    (typecheck)
 ✓ src/write-obligation.test.ts (8 tests) 238ms
 ✓ src/plan-scope.test.ts (28 tests) 8ms
 ✓ src/boundary-guard.test.ts (24 tests) 3148ms
 Test Files  36 passed (36)
      Tests  1428 passed (1428)
```

## Exit condition check

Every path, section and command the routine names, checked against `origin/develop` (`git cat-file -e`, `grep -n`):

```
OK  on develop: .claude/commands/quality-audit.md
OK  on develop: Docs/AUTOPILOT_MANDATE.md
OK  on develop: Docs/tickets/EXECUTOR_ROUTINE.md
OK  on develop: Docs/tickets/DRIFT_AUDIT_STATE.md
OK  on develop: Docs/tickets/reports
OK  on develop: scripts/merge-pr.sh
OK  on develop: .claude/agents/reviewer.md
OK  on develop: .claude/hooks/session-git-hygiene.sh
OK  on develop: .claude/hooks/session-db-local.sh
OK  on develop: .claude/hooks/session-db-remote.sh
EXECUTOR_ROUTINE.md:107:## Sandbox facts
AUTOPILOT_MANDATE.md:34:## 3. The night shift
AUTOPILOT_MANDATE.md:71:### The Sunday audit      (new in this PR)
.claude/agents/reviewer.md:2:name: reviewer
```

- `/quality-audit` is the command file above; `/simplify` is built into Claude Code and listed in this session's skills.
- The open-record-PR query in step 2 ran and exited 0 with no rows. Adapted to closed shift PRs (state, branch prefix and title), it returned #789, #778, #774, #756 and #736, all opened by the session's account, and nothing for another login.
- Step 1's history check, in a throwaway shallow clone (depth 1, since removed): fetching the start commit by sha left `merge-base --is-ancestor` failing (exit 1, range of 1 commit); after `git fetch --unshallow` it passed (494 commits), and the snippet as written exited 0.
- `git diff --name-only origin/develop...HEAD` lists only `.md` files.
- Deferred: the first scheduled run is the real test. It can only happen after this merges and the schedule exists. After it, check that the record PR was opened and merged, at most four directories got `/simplify`, and the rest are listed with their start commits.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Short run. Extra reading beyond the Context files: `reviewer.md`, `merge-pr.ts` and the report guard, to confirm that a reviewer can merge a record PR that has no ticket.

**Retry log:** 0 retries.

## Anything Alex must decide

- `QUALITY_ROUTINE.md` is not on the must-approve list, so a later PR could change what the Sunday run does without your approval. `MORNING_REPORT.md` is the same. Adding it is a guard change, outside this ticket.
- Additions to the plan: the record PR has a fixed title (`chore: quality audit <date>`), matched on a `claude/*` branch in case the git proxy rejects the `chore/` name, and it is matched by author too; setup checks the history the audit needs; owed flaky tests and performance run first.
