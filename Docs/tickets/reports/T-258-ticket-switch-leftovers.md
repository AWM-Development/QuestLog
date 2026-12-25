# T-258 — Leftovers before the ticket switch

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-258-ticket-switch-leftovers
**Diff:** 8 source and test files under `packages/ci/src/` and `turbo.json`, plus this report, a changelog entry and a note
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A failed issue read is tried again, and a second failure puts its reason in the shift record and the morning facts' `errors`. The gate guard names blockers as the picker does, a wrong `--filed` id is described for the ticket source, the `@questlog/ci#test` inputs cover `usage-capture`, and one flaky test is fixed.

## Test evidence

Red, before the code (gate guard, shift record and morning facts tests):

```
 Test Files  3 failed (3)
      Tests  13 failed | 115 passed (128)
```

Green, `packages/ci`:

```
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > reads the issues again, and says nothing when that works 4ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records why after a second failure: the HTTP status 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records why after a second failure: a timeout, without the query 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records why after a second failure: no token 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records why after a second failure: the code, with nothing on stderr 3ms
 ✓ src/write-shift-record.test.ts > write-shift-record, with ticketSource issues > records why after a second failure: neither 4ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > takes what gh said, twice over, to the morning facts' errors 3033ms
 ✓ src/morning-facts.test.ts > gatherFacts, with ticketSource issues > says why the record couldn't list them 0ms
 ✓ src/gate-guard.test.ts > gate-guard CLI against a real git repo > reads this PR's issue from GitHub when the base branch says so 3401ms
 ✓ src/import-tickets.test.ts > the command line > ends with the counts on a lost connection 665ms
 ✓ src/import-tickets.test.ts > the command line > ends with the counts on an error page 955ms
 Test Files  30 passed (30)
      Tests  1240 passed (1240)
```

`pnpm lint` (9 of 9 tasks), `pnpm typecheck` (9 of 9) and `pnpm build` (4 of 4) pass. The other packages' tests weren't run locally: the worktree's database couldn't be created (Docker had no free network address range) and no file of theirs changed. CI runs them.

`@questlog/ci#test` hash, from `turbo run test --filter=@questlog/ci --dry=json`, with a line appended to `packages/core/src/usage-capture/budget-guard.ts`:

```
before clean: d42f644b573bdf2a
before usage-capture edited: d42f644b573bdf2a
after clean: f0037bb5a2eb9e50
after usage-capture edited: 0f9bdefa0d6b136b
```

The "ends with the counts on" case, run 30 times in a row:

```
passes: 30/30
      Tests  2 passed | 47 skipped (49)
```

## Exit condition check

- All tests green, typecheck and lint clean: above, and CI for the other packages.
- A gate guard test fails if the author isn't passed: `gate-guard.test.ts`, "reads this PR's issue from GitHub when the base branch says so" (red before the fix).
- The hash changes with a `usage-capture` file: above.
- The flaky case passes 30 times in a row: above.
- A read that fails once records normal states and no warning: `write-shift-record.test.ts`, "reads the issues again, and says nothing when that works".
- Two failures put `gh`'s reason in the Problems line and the morning facts' `errors`: same file, "takes what gh said, twice over, to the morning facts' errors", with a stand-in `gh` on the real `execFileSync` path.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's step 6 changed during the run, which meant one rewrite of the reason's fallback. Retries: 1 environment_setup (database network), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

Nothing beyond approving the merge. An error that isn't a command's (for instance an issue with two `priority:` labels) still shows as "no reason given; see the shift's output", because its text can repeat issue text.
