# T-208 — Hooks that enforce the shift's time limits

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-208-shift-time-hooks
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A hook that reads `tmp/shift.json` and refuses calls that break the shift's time, budget or lane limits. Without the file it exits in shell. The rules are in `packages/core/src/usage-capture/shift-limits.ts`.

## Test evidence

Red, with the hook script moved aside: `Test Files 1 failed (1)`, `Tests 80 failed | 2 passed (82)`.

```
pnpm lint       9 successful, 9 total
pnpm typecheck  9 successful, 9 total
pnpm build      4 successful, 4 total
packages/core   Test Files 39 passed (39), Tests 605 passed (605)
packages/ci     Test Files 9 passed (9), Tests 319 passed (319)

 ✓ |core| src/usage-capture/shift-limits.test.ts > new agent launches > are allowed at minute 84, by either tool name
 ✓ |core| src/usage-capture/shift-limits.test.ts > new agent launches > are denied from minute 85, except a reviewer
 ✓ |core| src/usage-capture/shift-limits.test.ts > new agent launches > still allow a reviewer at minute 104 but not at 105
 ✓ |core| src/usage-capture/shift-limits.test.ts > lanes > deny a launch when full and allow it once freed
 ✓ |core| src/usage-capture/shift-limits.test.ts > continuing an agent > at minute 104 exits 0
```

Server, MCP, observability and web suites were not run: nothing they import changed.

Second round (pinning, expiry, session scope), red before the change: `Tests 29 failed | 85 passed (114)`.

Third round (review fixes), red before the change: `Tests 25 failed | 112 passed (137)`.

Hook time, median: 27 ms with no shift file (the same as an empty bash hook), 155 to 195 ms with one.

## Exit condition check

- Payloads piped through the script at minutes 84, 85, 104, 105, 121, 179 and 181: `shift-limits.test.ts`. The ticket named 84, 86, 104 and 106; the exact boundaries are stricter.
- No shift file, corrupt file, spend cap, ticket cap (reviewer and implementer), lanes full and freed, call from a worktree: same file.
- Live: Claude Code 2.1.2, in a scratch project with a temporary shift file, ran the hook on `SubagentStart` and `SubagentStop` and it wrote the lane file. A live denial was **not** proven: the headless CLI's login was rejected before the model made a tool call.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The live run showed Claude Code starting agents of its own at session open, which changed how lanes are counted.

**Retry log:** 2 retries, both `genuine_bug_caught_by_test` (test fixtures lacked a transcript; heredoc bodies inside `$(…)` were read as commands). Usage and cost capture skipped, as instructed for this lane.

## Anything Alex must decide

- The PR touches factory controls, so CI needs the `alex-approved` label.
- The limits apply only to the shift's own session, and lift 60 minutes after its deadline.
- `Docs/tickets/shift-records/` and `tmp/handoff/` are new paths chosen here for T-221 and T-220.
