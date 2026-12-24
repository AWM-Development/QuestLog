# T-208 — Hooks that enforce the shift's time limits

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-208-shift-time-hooks
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A hook that reads `tmp/shift.json` and refuses calls that break the shift's time, budget or lane limits. Without the file it exits in shell. The rules are in `packages/core/src/usage-capture/shift-limits.ts`.

## Test evidence

Red, with the hook script moved aside: the shift-limits suite failed (see the PR description for totals).

```
pnpm lint       9 successful, 9 total
pnpm typecheck  9 successful, 9 total
pnpm build      4 successful, 4 total
packages/core   Test Files 38 passed (38), Tests 519 passed (519)
packages/ci     Test Files 8 passed (8), Tests 283 passed (283)
```

Server, MCP, observability and web suites were not run: nothing they import changed.

Hook time, median: 26 ms with no shift file (an empty bash hook takes 25 ms), 145 ms with one.

## Exit condition check

- Payloads piped through the script at minutes 84, 85, 104, 105 and 121: `shift-limits.test.ts`. The ticket named 84, 86, 104 and 106; the exact boundaries are stricter.
- No shift file, corrupt file, spend cap, ticket cap (reviewer and implementer), lanes full and freed, call from a worktree: same file.
- Live: Claude Code 2.1.2, in a scratch project with a temporary shift file, ran the hook on `SubagentStart` and `SubagentStop` and it wrote the lane file. A live denial was **not** proven: the headless CLI's login was rejected before the model made a tool call.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The live run showed Claude Code starting agents of its own at session open, which changed how lanes are counted.

**Retry log:** 2 retries, both `genuine_bug_caught_by_test` (test fixtures lacked a transcript; heredoc bodies inside `$(…)` were read as commands). Usage and cost capture skipped, as instructed for this lane.

## Anything Alex must decide

- The PR touches factory controls, so CI needs the `alex-approved` label.
- The limits apply to every session in the checkout while a shift file exists, not only the shift's.
- `Docs/tickets/shift-records/` and `tmp/handoff/` are new paths chosen here for T-221 and T-220.
