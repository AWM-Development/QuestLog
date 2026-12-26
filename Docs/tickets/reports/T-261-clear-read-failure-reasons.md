# T-261 — Every failed read in a shift says what went wrong

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-261-clear-read-failure-reasons
**Diff:** 11 source and test files, plus the wrap-up files
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A failed read now gives a short reason in the shift record and in the morning facts' `errors`, from one shared function. A retry that worked is listed under Problems, and `gh` and `git` calls the two reach are stopped after 60 seconds.

## Test evidence

Red, before the implementation:

```
 Test Files  4 failed (4)
      Tests  16 failed | 126 passed (142)
```

Green:

```
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > says why in both outputs: two labels of one kind 160ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > says why in both outputs: an exit with no message 151ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > says why in both outputs: a signal 152ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > says why in both outputs: output that isn't JSON 140ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > records a read that failed once and then worked 155ms
 ✓ src/write-shift-record.test.ts > write-shift-record, the real dependencies > stops a call that hangs, and still writes the record 1602ms

pnpm --filter @questlog/ci test
 Test Files  32 passed (32)
      Tests  1299 passed (1299)
packages/core: npx vitest run src/usage-capture
 Test Files  9 passed (9)
      Tests  373 passed (373)
pnpm lint        Tasks: 9 successful, 9 total
pnpm typecheck   Tasks: 9 successful, 9 total
pnpm build       Tasks: 4 successful, 4 total
```

The full `pnpm test` was left to CI, as another lane shared the machine.

## Exit condition check

- Tests, typecheck, lint: above.
- Each of the five cases with a stand-in `gh`: `write-shift-record.test.ts`, "says why in both outputs", "records a read that failed once and then worked" and "stops a call that hangs". The hanging stand-in runs with a limit of 0.5 seconds. A hanging `git` is covered in `guard-utils.test.ts`.
- No title or body in either output, including output that isn't JSON: the same "says why in both outputs" cases.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Stayed tight: the plan named every change. The draft PR was opened after the first code checkpoint rather than at pick-up.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck (a test constant declared in the wrong block).

## Anything Alex must decide

- The morning facts now say "no reason given" for any plain error, including a shift record or a `budget.json` that can't be parsed. Their full message is on stderr. A follow-up could make those `ReadError`s.
- Some `git` calls still have no limit, being outside the plan's list: `resolveRepoRoot`, `primaryCheckout` and the shell scripts' own `git fetch`.
- A later run of the record in the same shift drops the second-try line if its own read works first time, as the plan's "lines a rerun replaces" has it.
