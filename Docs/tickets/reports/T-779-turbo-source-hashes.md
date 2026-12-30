# T-779 — Turbo can replay an old test pass after a shared package changes

**Outcome:** shipped
**Branch:** fix/m-autopilot/t-779-turbo-source-hashes
**Diff:** turbo.json, one test file, changelog, implementation note, this report
**Complexity tier:** not stated on the ticket
**Strategy-gate flag:** no

## What shipped

`turbo.json` has a `transit` task, so the `test` and `typecheck` hashes of a package now include the source of the packages it imports. Imports that bypass `package.json` have explicit inputs.

## Test evidence

The new test failed first (`5 failed | 6 passed`, then `1 failed | 13 passed` for the `mcp-stdio` case) and then passed (`15 passed`). After review, `@questlog/core#typecheck` was added for its import of `packages/ci/src/test-setup.ts`: red `1 failed | 18 passed`, then `20 passed`, which counts the added input assertions.

`pnpm lint`, `pnpm typecheck` and `pnpm test`, each replayed from the cache after the forced run below:

```
lint
 Tasks:    10 successful, 10 total
Cached:    10 cached, 10 total
  Time:    71ms >>> FULL TURBO
typecheck
 Tasks:    10 successful, 10 total
Cached:    10 cached, 10 total
  Time:    88ms >>> FULL TURBO
test
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
  Time:    101ms >>> FULL TURBO
@questlog/ui:test:  Test Files  6 passed (6)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/ci:test:  Test Files  39 passed (39)
@questlog/ci:test:       Tests  1835 passed (1835)
@questlog/core:test:  Test Files  49 passed (49)
@questlog/core:test:       Tests  990 passed (990)
@questlog/mcp:test:  Test Files  37 passed (37)
@questlog/mcp:test:       Tests  263 passed (263)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  66 passed (66)
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  360 passed (360)
@questlog/observability-dashboard:test:  Test Files  16 passed (16)
@questlog/observability-dashboard:test:       Tests  79 passed (79)
@questlog/web:test:  Test Files  48 passed (48)
@questlog/web:test:       Tests  321 passed (321)
```

## Exit condition check

Before the fix, a comment added to `packages/shared/src/index.ts`:

```
@questlog/shared#lint 1f185decc4b390c0 -> 350016bed148023e
@questlog/shared#typecheck 09751702ed56b6b1 -> d4a8d2f2ebde6281
```

and to `packages/ui/src/buttons/Button.test.tsx`:

```
@questlog/ui#lint 6c4b71036edc3982 -> 943bd9b6bcfe6077
@questlog/ui#test 663356fbfec0fb78 -> 7a74b61a9977e49d
@questlog/ui#typecheck 0fdb5ec37c698533 -> 3e8b2f17aa7ca971
```

After the fix, `shared`:

```
@questlog/ci#test 1023a39b61210c93 -> f55e88ebae7dc5ee
@questlog/ci#typecheck 58732a0c81648bf6 -> fb15f4e6a6eabf3a
@questlog/core#test 298f7d271d80e3dd -> 776b0dedd2479086
@questlog/core#typecheck 59f63a3179ddb634 -> 0115811614fdb2c3
@questlog/mcp#test 963a11ed9f479e72 -> 535c23ac6e11d072
@questlog/mcp#typecheck b1adecc5407e9879 -> 70d03d6ea9c0fcf4
@questlog/mcp-stdio#test 1c87c7348bdd6bae -> 4d81416bcb3f7680
@questlog/mcp-stdio#typecheck e87f2bf872ec4319 -> 7df14eabcd9eb368
@questlog/observability#test 3047c4a8142b1554 -> 7f1020a635d5ecdc
@questlog/observability#typecheck cc9fe864e4ad6432 -> fd502591ff3a1b2a
@questlog/observability-dashboard#test e4f64e7ca4781119 -> ec451106cbee1fe8
@questlog/observability-dashboard#typecheck 3c90e5cc8359abb6 -> 4f60ab8ce06fb2ea
@questlog/server#test efca540a49033099 -> 3bb09b1da1c16090
@questlog/server#typecheck d7bad6db13a5152a -> 3cbb48d418ea95fd
@questlog/shared#lint 1f185decc4b390c0 -> 350016bed148023e
@questlog/shared#typecheck 62794e9f41606b53 -> 8579262be9e5426a
@questlog/web#test eb085a5fa67c83ec -> e4cd120f208781d8
@questlog/web#typecheck 9e5bfcbf7ce63c08 -> d690dd80c13971b4
```

`ui`:

```
@questlog/observability-dashboard#test e4f64e7ca4781119 -> d957ddf4ca80f0aa
@questlog/observability-dashboard#typecheck 3c90e5cc8359abb6 -> bc8245c1b37eb378
@questlog/ui#lint 6c4b71036edc3982 -> 943bd9b6bcfe6077
@questlog/ui#test 45b69b3e9b42f09d -> 26a30102052432a0
@questlog/ui#typecheck b519aacd07e4fd34 -> 5ebe8eb540ba39de
@questlog/web#test eb085a5fa67c83ec -> 9f38995ae058dab3
@questlog/web#typecheck 9e5bfcbf7ce63c08 -> 8c51985d2c1159b6
```

`apps/server/src/server.ts`:

```
@questlog/mcp-stdio#typecheck e87f2bf872ec4319 -> 10919b29f4c1f82f
@questlog/observability-dashboard#test e4f64e7ca4781119 -> b587a0a9a6b9df0a
@questlog/observability-dashboard#typecheck 3c90e5cc8359abb6 -> 71351d8c903ef252
@questlog/server#lint d6534a1f31c6d836 -> 36272b7e31cd24f8
@questlog/server#test efca540a49033099 -> 10c1a691d1b52414
@questlog/server#typecheck d7bad6db13a5152a -> bfd3a643ee2f885f
@questlog/web#test eb085a5fa67c83ec -> dcfe0b0566b0c478
@questlog/web#typecheck 9e5bfcbf7ce63c08 -> 60cc336e1af642b8
```

With nothing changed, two dry runs gave identical hashes, and two further runs were `29 cached, 29 total`.

Times for `turbo test typecheck lint --continue`, one run each, on a machine shared with other work:

| | uncached (`--force`) | cached |
| --- | --- | --- |
| before | 4m19s | 0.6s |
| after | 3m24s | 0.6s |

Nothing waits on `transit`, so the difference is noise. In both forced runs one test in `packages/observability/src/cli.test.ts` hit its 5s timeout (a different test each time); it passed on the next run.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

**Retry log:** 0 retries.

## Anything Alex must decide

Nothing to decide. Judgment call: `@questlog/mcp-stdio#typecheck` got inputs the plan didn't list, because `query-lore.e2e.test.ts` imports `apps/server` without depending on it.

Possible follow-ups, not changed here (neither is a workspace package's source): `packages/mcp/src/version.ts` imports the root `package.json`, whose version is not in the `mcp` hashes; `packages/ci` tests read files missing from `@questlog/ci#test`'s inputs, such as `.github/workflows/ci.yml` and `Docs/tickets/EXECUTOR_ROUTINE.md`.
