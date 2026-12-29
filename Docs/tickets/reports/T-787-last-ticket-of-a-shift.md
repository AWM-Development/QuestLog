# T-787 — A shift can't start its last ticket

**Outcome:** shipped
**Branch:** fix/m-autopilot/t-787-last-ticket-of-a-shift
**Diff:** 11 files; see the PR for line counts
**Complexity tier:** from the issue's labels
**Strategy-gate flag:** no

## What shipped

At the ticket cap, the shift hook lets the implementer of a recorded ticket launch once. Recording a ticket beyond the cap fails. The routine gives one order: record, then launch.

## Test evidence

Red, before the code:

```
× add-ticket > fails past the cap and leaves the file alone
× the last ticket of a shift > launches its implementer once
× the last ticket of a shift > can repeat a launch that never started
× the last ticket of a shift > can repeat a launch that failed
× the last ticket of a shift > counts a launch whose result arrives before its start
× the last ticket of a shift > remembers a launch made below the cap
× the last ticket of a shift > reads a lanes file without launches as none
      Tests  7 failed | 284 passed (291)
```

Green:

```
pnpm lint       Tasks: 10 successful, 10 total
pnpm typecheck  Tasks: 10 successful, 10 total
pnpm build      Tasks: 4 successful, 4 total
@questlog/core  Test Files 47 passed (47), Tests 933 passed (933)
@questlog/ci    Test Files 36 passed (36), Tests 1428 passed (1428)
```

After the review notes: the exceptions apply to agent launches only, the recording check uses membership, and tests hold the lane limit and minute 85. `src/usage-capture` 393 passed; `@questlog/ci` 1428 passed; lint and typecheck pass.

## Exit condition check

- 8 of 8 recorded, the eighth launches once: `shift-limits.test.ts`, "the last ticket of a shift".
- A second launch and an unrecorded ticket are refused: same block.
- Recording past the cap fails: `start-shift.test.ts`, "fails past the cap and leaves the file alone" (trial cap of 4).
- Reviewers still launch; the spend cap refuses every launch: same hook block.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

0 retries on the logic; one format fix from lint and one line over the routine's line limit.

## Anything Alex must decide

- At the cap, the routine's "resume once with a fresh agent" and "a failed Haiku implementer goes to Sonnet" are still refused for the same ticket, as the plan asks. Say if a second launch should be possible there.
- One check beyond the plan, stricter: only the first `ticketCap` recorded tickets may use the exception.
