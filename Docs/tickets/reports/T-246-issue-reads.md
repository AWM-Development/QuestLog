# T-246 — Read tickets and gates from GitHub issues over REST

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-246-issue-reads
**Diff:** code, tests and config in the PR's file list
**Complexity tier:** S
**Strategy-gate flag:** yes

## What shipped

`packages/ci/src/issues.ts` reads issues and their `blocked by` dependencies and maps them to ticket fields. `budget.json` has `ticketSource` and `ticketAuthor`, and `scripts/probe-issues.sh` checks the two endpoints. Nothing switches on any of it.

## Test evidence

Red, before the code: `issues.test.ts` failed with `Cannot find module './issues.js'`; `budget-guard.test.ts` had `5 failed | 43 passed (48)`.

Green: `pnpm lint` and `pnpm typecheck` 9/9 tasks, `pnpm build` 4/4, dead-code guard passed. `pnpm test` (5 of 8 tasks replayed from the turbo cache; `ci`, `core` and `mcp` ran):

```
observability            57 passed
server                  228 passed
web                     262 passed
observability-dashboard  77 passed
mcp-stdio                 5 passed
ci                     1086 passed
mcp                     192 passed
core                    793 passed
```

## Exit condition check

- Tests, typecheck, lint: above.
- Each label kind and one `blocked by`: `issues.test.ts`, "maps each label kind and the other ticket fields".
- Pull request not returned: `issues.test.ts`, "does not return a pull request as a ticket".
- `ticketSource` is `files`: `budget-guard.test.ts`, "reads the repo's own file, still on ticket files".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse map was enough. 1 retry: `mechanical_lint_typecheck` (a test fixture's `ticketSource` widened to `string`).

## Anything Alex must decide

- The label naming (implementation note) is a choice the gate left open.
- Scope item 4 has Alex run the probe; it was run once in this shift's cloud session and recorded in the note.
