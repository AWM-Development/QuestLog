# T-754 — A report-storage test fails now and then on a busy machine

**Outcome:** shipped
**Branch:** fix/m-bug/t-754-flaky-ingest-cli-test
**Diff:** 2 files, both docs
**Complexity tier:** none given on the issue's body
**Strategy-gate flag:** no

## What shipped

The cause, shown by a run. No code changed: `T-979` had already given the test a 20-second limit, and it holds under the load that breaks the old one.

## Cause

"ingest script — repo-root .env (T-182)" starts `cli.ts` with `tsx` in a child process. The time that start takes grows as the child waits for a processor, and on a busy machine it passes Vitest's default limit of 5 seconds.

The same test alone takes 984 ms on an idle-to-light machine. Every one of the 20 loaded runs below took more than 5 seconds.

## The failing run

4 cores, 48 busy loops, `{ timeout: 20_000 }` removed for this run only and then restored. It failed on the first try.

```
06:25:35 started 48 loops, nproc 4
06:26:54 step1-1 rc=1 loops=48 load=43.55 | 12369ms |       Tests  1 failed | 11 passed (12)

 × src/cli.test.ts > ingest script — repo-root .env (T-182) > still warns and exits 0 when neither the shell nor .env sets it 12369ms
   → Test timed out in 5000ms.
```

## 20 runs of the file as it is on `develop`, same load

`pnpm --filter @questlog/observability exec vitest run src/cli.test.ts --reporter=verbose`. The time is the script test's own. `load` is the 1-minute load average after the run.

```
06:46:22 started 48 loops, nproc 4
run  1 rc=0 loops=48 load=30.58 |  6963ms | 12 passed (12)
run  2 rc=0 loops=48 load=37.38 |  6379ms | 12 passed (12)
run  3 rc=0 loops=48 load=43.85 | 14312ms | 12 passed (12)
run  4 rc=0 loops=48 load=47.13 |  6610ms | 12 passed (12)
run  5 rc=0 loops=48 load=48.58 |  7423ms | 12 passed (12)
run  6 rc=0 loops=48 load=49.02 |  8487ms | 12 passed (12)
run  7 rc=0 loops=48 load=49.15 |  6025ms | 12 passed (12)
run  8 rc=0 loops=48 load=49.57 |  6121ms | 12 passed (12)
run  9 rc=0 loops=48 load=50.27 |  7187ms | 12 passed (12)
run 10 rc=0 loops=48 load=50.29 |  5481ms | 12 passed (12)
run 11 rc=0 loops=48 load=50.27 |  8515ms | 12 passed (12)
run 12 rc=0 loops=48 load=50.11 |  6964ms | 12 passed (12)
run 13 rc=0 loops=48 load=50.04 |  5741ms | 12 passed (12)
run 14 rc=0 loops=48 load=50.05 |  6751ms | 12 passed (12)
run 15 rc=0 loops=48 load=49.76 |  6771ms | 12 passed (12)
run 16 rc=0 loops=48 load=49.54 |  6383ms | 12 passed (12)
run 17 rc=0 loops=48 load=49.65 |  5908ms | 12 passed (12)
run 18 rc=0 loops=48 load=49.68 |  6326ms | 12 passed (12)
run 19 rc=0 loops=48 load=49.49 |  6477ms | 12 passed (12)
run 20 rc=0 loops=48 load=49.76 |  6455ms | 12 passed (12)
```

20 of 20 passed. Slowest 14.3 s, median 6.5 s.

An earlier set was cut off after 16 runs by the time limit on the script that drove it, not by a test. All 16 passed. Other work on the machine pushed its load to 66, and its slowest script test took 16.8 s.

## Test evidence

`pnpm exec turbo lint typecheck build test --force`, exit 0:

```
@questlog/ui:test:             Tests  50 passed (50)
@questlog/mcp-stdio:test:      Tests  7 passed (7)
@questlog/observability:test:  Tests  56 passed (56)
@questlog/server:test:         Tests  369 passed (369)
@questlog/web:test:            Tests  333 passed (333)
@questlog/ci:test:             Tests  1922 passed (1922)
@questlog/mcp:test:            Tests  275 passed (275)
@questlog/core:test:           Tests  1027 passed (1027)
 Tasks:    29 successful, 29 total
Cached:    0 cached, 29 total
```

## Exit condition check

- All tests green, typecheck and lint clean: above.
- Cause named, with a run that shows it: "Cause" and "The failing run".
- 20 runs of the file under the same load pass: the table.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Most of the time was the loaded runs. One set of 20 had to be repeated because the limit on the driving script was too short.

**Retry log:** 0 retries.

## Anything Alex must decide

None. To know: the 20-second limit held, but the slowest run seen took 16.8 s, at a load of about 16 per core. A machine busier than that could pass it.

The issue also mentions two tests failing together. `T-979` removed the second of them, so only one was run here.
