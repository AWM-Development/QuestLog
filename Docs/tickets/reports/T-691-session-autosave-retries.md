# T-691 — A failed session save is not retried until the next keystroke

**Outcome:** shipped
**Branch:** fix/m-bug/t-691-session-autosave-retries
**Diff:** 6 code and test files, plus wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A failed session save is retried with a growing delay, and at once after signing in again. Saves go out one at a time, and each session's text only goes to that session.

## Test evidence

Red, before the implementation (hook, `api-fetch` and auth tests):

```
 Test Files  3 failed (3)
      Tests  13 failed | 34 passed (47)
```

Green (`src/features/session-log`, `src/lib/api-fetch.test.ts`, `src/features/auth`):

```
 Test Files  15 passed (15)
      Tests  108 passed (108)
```

`pnpm lint` and `pnpm typecheck`: 9 of 9 tasks successful. `pnpm build`: 4 of 4. `pnpm dead-code:check`: no new findings. The full test suite is left to CI, because another lane shares this machine.

## Exit condition check

- First save fails, second succeeds, no typing: `useSessionAutoSave.test.ts`, "saves after a failure with no further typing".
- Text changes during a retry: same file, "saves only the latest text last when it changes during a retry".
- Tests, typecheck, lint: above; the full suite is CI's.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

0 retries.

## Anything Alex must decide

Nothing. Two limits of the plan's design, as possible follow-ups:

- A session left behind gets one more send. If that fails, its unsaved text is gone.
- The queue belongs to one hook instance. After docking, the new panel does not wait for a save the editor still has queued, so on a slow connection the older one could land last.
