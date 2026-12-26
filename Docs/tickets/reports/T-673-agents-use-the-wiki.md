# T-673 — Agents read the wiki and keep it current

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-673-agents-use-the-wiki
**Diff:** the 11 files in the plan's scope, plus the changelog fragment and this report
**Complexity tier:** not recorded in the ticket body
**Strategy-gate flag:** yes (`G-061`, resolved)

## What shipped

`AGENTS.md` states the wiki rule once, and the review, implementer, ticket-writing and gate instructions point at it. CI's implementation-note check accepts a changed wiki page.

## Test evidence

Before the `ci.yml` change: `write-obligation.test.ts`, `Tests  1 failed | 7 passed (8)` (the wiki page case).

After:

```
pnpm lint       Tasks: 9 successful, 9 total (8 cached)
pnpm typecheck  Tasks: 9 successful, 9 total (8 cached)
pnpm build      Tasks: 4 successful, 4 total
pnpm --filter @questlog/ci test
  ✓ src/write-obligation.test.ts (8 tests) 388ms
  Test Files  32 passed (32)
       Tests  1290 passed (1290)
```

The other packages' suites are left to CI: nothing in them changed.

## Exit condition check

- Tests, typecheck, lint: above; the full suite is CI's.
- Changed wiki page passes, fragment passes, neither or only `Home.md`, `_Sidebar.md` or `Page-format.md` fails, with a service file changed: `packages/ci/src/write-obligation.test.ts`.
- `grep -l "Docs/wiki/"` lists `AGENTS.md`, `REVIEW.md`, the implementer, `ticket-writer`, `/ungate` and `GATE_SPEC.md`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

No retries.

## Anything Alex must decide

Merge approval: the change touches CI, agent instructions and `AGENTS.md`.
