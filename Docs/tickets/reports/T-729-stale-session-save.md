# T-729 — A late save can overwrite newer session text

**Outcome:** shipped
**Branch:** fix/m-bug/t-729-stale-session-save
**Diff:** 17 files, mostly the generated drizzle snapshot
**Complexity tier:** none given in the issue (plan risk: routine)
**Strategy-gate flag:** no

## What shipped

The website numbers each save of session text, and the server refuses one numbered below the last it stored from the same page load. A save by another writer in between lifts that protection (`Docs/implementation-notes.d/T-729.md`).

## Test evidence

Red, before the code (tests only, commit `eb9b9c97`):

```
core    session.service          Tests  3 failed | 26 passed (29)
server  routers/session          Tests  2 failed | 6 passed (8)
web     saver + save hook        Tests  2 failed | 6 passed (8)
```

After, `turbo lint typecheck build --force`: `Tasks: 22 successful, 22 total`.

`turbo test --continue --force`, run beside another lane's suite:

```
mcp-stdio                 Tests  5 passed (5)
observability-dashboard   Tests  77 passed (77)
server                    Tests  359 passed (359)
web                       Tests  365 passed (365)
ci                        Tests  1428 passed (1428)
mcp                       Tests  238 passed (238)
core                      Tests  879 passed (879)
observability             Tests  2 failed | 62 passed (64)   (both "Test timed out in 5000ms")
```

`observability` alone: `Test Files 11 passed (11)`, `Tests 64 passed (64)`.

## Exit condition check

- Tests, typecheck and lint: above.
- Late save refused and newer text kept: `session.service.test.ts`, "refuses a save sent earlier but applied later".
- A caller with no version still saves: same file, "saves without a version and keeps the stored one".
- A refused save isn't shown as saved: `useSaveSessionContent.test.ts`, "rejects a refused save"; `session-saver.test.ts`, "numbers every send higher".

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

One rerun of the full suite: both lanes wrote the same log file name in the shared scratchpad. 1 retry: `environment_setup` (the observability timeouts).

## Anything Alex must decide

None.
