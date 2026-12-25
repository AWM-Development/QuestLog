# T-248 — The shift picker reads issues and committed plans

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-248-picker-reads-issues
**Diff:** code, tests and wrap-up files in the PR's file list
**Complexity tier:** M
**Strategy-gate flag:** yes

## What shipped

With `ticketSource: "issues"`, the picker takes its tickets from issues and their plans from `Docs/tickets/plans/`. `issues.ts` has `ticketConfigAt` and `planPath`. The setting is still `files`, whose behaviour is unchanged.

## Test evidence

Red: the new tests against develop's `pick-tickets.ts` and `issues.ts`: `Tests  21 failed | 65 passed (86)`. The review's tests against the reviewed commit: `Tests  5 failed | 87 passed (92)`.

Green: `pnpm lint` and `pnpm typecheck` 9/9 tasks, `pnpm build` 4/4. `pnpm test`, 8/8 tasks (6 replayed from the turbo cache), after the review fixes:

```
mcp-stdio                   5 passed
observability-dashboard    77 passed
web                       293 passed
server                    319 passed
observability              57 passed
mcp                       213 passed
ci                       1118 passed
core                      811 passed
```

From the new block of `pick-tickets.test.ts`:

```
   ✓ the CLI > with ticketSource issues > takes its tickets and their titles from issues, not the files  1309ms
   ✓ the CLI > with ticketSource issues > skips another login's issue, one not ready and a gate, each with why  1515ms
   ✓ the CLI > with ticketSource issues > takes nothing from the text of another login's issue  1303ms
   ✓ the CLI > with ticketSource issues > is P0 on the label alone  1678ms
   ✓ the CLI > with ticketSource issues > is P0 on the plan file alone  1682ms
   ✓ the CLI > with ticketSource issues > takes the label over the plan file  1304ms
```

## Exit condition check

- Tests, typecheck, lint: above.
- `files`: every existing picker test passes; no existing case was edited (the fixture's git helper moved up one scope).
- `issues`: another login, no ready label and a self-filed P0 are each skipped with a reason: `pick-tickets.test.ts`, "with ticketSource issues".
- A failed issue listing prints `PICK_FAILED` and picks nothing: same block, "picks nothing when".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's reuse map was enough. 2 retries: 1 `mechanical_lint_typecheck` (the file's own `Pick` interface shadows the utility type), 1 `genuine_bug_caught_by_test` in the test fixture (login matched with case).

## Anything Alex must decide

- Choices beyond the plan's wording (implementation note): a `Model:` line from the `model:` label, and only the ticket author's issues become tickets.
- A closed `not planned` issue counts as done, as the plan says, so it unblocks what waited on it.
