# T-231 — A confirm token only works for the tool that issued it

**Outcome:** shipped
**Branch:** fix/m-bug/t-231-confirm-token-tool-check
**Diff:** 13 files with this report
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Confirming with another tool's token now returns a `VALIDATION_ERROR` naming the right confirm tool, and saves nothing. No tool's inputs or outputs changed.

## Test evidence

Red, before the change:

```
core write-request.service.test.ts   Tests  9 failed | 3 passed (12)
mcp  generate-encounter.test.ts      Tests  1 failed | 18 passed (19)
```

After:

```
pnpm lint                            Tasks:    9 successful, 9 total
pnpm build                           exit 0
pnpm typecheck                       Tasks:    9 successful, 9 total
pnpm --filter @questlog/core test    Test Files  45 passed (45)   Tests  864 passed (864)
pnpm --filter @questlog/mcp test     Test Files  35 passed (35)   Tests  233 passed (233)
```

The core suite ran before a formatting-only fix to the service test file, which was then rerun (12 passed). Other packages' suites are left to CI.

## Exit condition check

- Tests, typecheck, lint: above.
- A `log_session` token passed to `confirm_generate_encounter`: `generate-encounter.test.ts` checks the error code and message, that no encounter was saved, and that `confirm_log_session` still accepts the token.

The expired-or-used-token tests pin behavior that already held. They failed before the change only because of the new signature.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One lint pass failed on formatting of the edited test file. 1 retry: `mechanical_lint_typecheck`.

## Anything Alex must decide

None.
