# T-826 — No ticket can stall without anyone noticing

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-826-no-silent-stalls
**Diff:** 28 files changed
**Complexity tier:** not set in the ticket (risk: escalate)
**Strategy-gate flag:** no

## What shipped

A ticket with no status is now a fault: a shift repairs what it can once started, the picker says so, and the record lists what is left. `status:owner` tickets are in the morning report every day until they close, and `--ask` takes only the id of an open gate or owner ticket.

## Test evidence

```
pnpm lint        Tasks: 10 successful, 10 total
pnpm typecheck   Tasks: 10 successful, 10 total
pnpm build       Tasks:  4 successful, 4 total

 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that tmp/worktrees/t-900 uses
 FAIL  src/lane-databases.test.ts > scripts that act on a lane's databases > reap-worktree.sh > keeps a pruned worktree's stack that .claude/worktrees/t-900 uses
 FAIL  src/measure-performance.test.ts > a search slowed on purpose > is reported
packages/ci      Test Files  2 failed | 36 passed (38)
                 Tests       3 failed | 1771 passed (1774)

packages/core    src/usage-capture, without the database setup
                 Test Files  9 passed (9)
                 Tests       400 passed (400)
```

The three `ci` failures: two "keeps a pruned worktree's stack" tests in `lane-databases.test.ts` (`T-848`, failing on `develop` too) and `measure-performance.test.ts` "a search slowed on purpose", which needs Postgres. This machine could not start the lane database (Docker had no free network address pool), so database-backed tests are left to CI. An earlier `core` run caught this branch's own fault: the hook read a `|` in the routine's `--ask` placeholder as a pipe.

Red, then green:

| Tests | Red | Green |
|---|---|---|
| `repair-status.test.ts` | module missing | 22 passed |
| `start-shift-sh.test.ts` | 2 failed, 8 passed | 10 passed |
| `pick-tickets.test.ts` | 3 failed, 88 passed | 91 passed |
| `morning-facts.test.ts` | 8 failed, 83 passed | 91 passed |
| `write-shift-record.test.ts` | 12 failed, 95 passed | 107 passed |
| Review round: repair, morning facts, record | 20 failed, 220 passed | all passed (357 with picker and issues) |
| Second round: repair parser (long runs left out of the red run; the old pattern never finishes on them) | 9 failed, 44 passed | 59 passed |
| Last round: underscore emphasis on a field name | 6 failed, 59 passed | 65 passed |

## Exit condition check

- Tests, typecheck, lint: above.
- Failing tests first for scope 1 to 4: the table above.
- The dry run lists no open ticket without a status: `bash scripts/start-shift.sh --dry-run` on 2026-12-29 exited 0, changed no file, and printed no `has no status: label` skip. The owner tickets read:

```
skip  T-040  only Alex can do it
skip  T-772  only Alex can do it
skip  T-823  only Alex can do it
```

The repair never wrote to GitHub: it ran against fakes, and over the 401 real non-gate ticket bodies, open and closed, with statuses removed and every write faked: 353 ready, 3 owner, 20 unreadable `Blocked on`, 19 mentioning `Gated on`, 6 with the banner. Every open ticket with a `Blocked on:` line came out ready, except `T-207` (banner) and `T-952` (mentions `Gated on`).

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

The routine's size limit took several passes of trimming. **Retry log:** 3 retries: 1 environment_setup (no lane database), 2 genuine_bug_caught_by_test (the blocked-issues projection quoted its output twice; the routine placeholder above).

## Anything Alex must decide

- A gate passed to `--ask` that is not the top decision is listed as that day's ask, then only counted under "more waiting" once the record is a day old. An owner ticket stays listed daily.
- "Those that block a P1 first" also puts a P0 first, and a blocked ticket with no priority label counts as P1, as the picker reads it.
- The repair leaves alone any ticket that mentions `Gated on`, even in prose, and any with a mention of `Blocked on` that is not a line of ids, bare or with the ticket spec's suffix. A reason in brackets after the suffix is not accepted (closed `T-188` and `T-189`), nor is a second mention in prose (closed `T-247` and `T-248`).
- Only directly blocked tickets are named and ranked in the owner list (review note 7, left out of this ticket).
- After the deadline, when nothing can be filed, `--ask` keeps free text and notes it under Problems rather than losing the question.
- The repair writes with `gh api` through `commandLines`, not `ghApi` in `merge-pr.ts`, so a failure keeps its reason and a hung call times out.
