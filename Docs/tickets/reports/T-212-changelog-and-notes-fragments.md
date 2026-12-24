# T-212 — One changelog and one notes file per ticket

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-212-changelog-and-notes-fragments
**Diff:** see the PR
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

Each ticket writes its own file in `Docs/changelog.d/` and `Docs/implementation-notes.d/`. `scripts/fold-changelog.sh` folds the changelog files into `CHANGELOG.md` at release. CI and the scope guard accept the new files, and the live rules point to them.

## Test evidence

Red, before the code:

```
 FAIL  src/scope-guard.test.ts > ... Docs/changelog.d/T-200.md as 0 out-of-scope warnings
 FAIL  src/scope-guard.test.ts > ... Docs/implementation-notes.d/T-200.md as 0 out-of-scope warnings
 FAIL  src/write-obligation.test.ts > write-obligation step > accepts a notes fragment
Error: Failed to load url ./fold-changelog.js
 Test Files  3 failed | 9 passed (12)
      Tests  3 failed | 368 passed (371)
```

After:

```
 Test Files  12 passed (12)
      Tests  384 passed (384)
```

`pnpm turbo lint typecheck build` passed; `actionlint` on `ci.yml` passed. Only `packages/ci` has changed code, so only its suite ran.

Two branches in a scratch repo, then a fold:

```
$ git merge T-301
Merge made by the 'ort' strategy.
 create mode 100644 Docs/changelog.d/T-301.md
$ git merge T-302
Merge made by the 'ort' strategy.
 create mode 100644 Docs/changelog.d/T-302.md
$ fold-changelog.sh 1.1.0
Folded 2 fragment(s) into CHANGELOG.md under 1.1.0: T-301.md, T-302.md
$ git status --short
 M CHANGELOG.md
 D Docs/changelog.d/T-301.md
 D Docs/changelog.d/T-302.md
```

## Exit condition check

- Tests, typecheck, lint: above.
- Two branches merge without conflict: the run above.
- Fold script and guards covered: `fold-changelog.test.ts`, `write-obligation.test.ts`, `scope-guard.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. Usage and cost capture skipped.

**Retry log:** 2 retries: 1 genuine_bug_caught_by_test (the wrapper, run from outside the repo, found no pnpm project and exited 0; seen in the scratch run, then pinned by a test), 1 mechanical_lint_typecheck (formatting).

## Anything Alex must decide

None. A fold cuts a version section holding the fragments followed by whatever was under `[Unreleased]`; with no fragments and an empty `[Unreleased]` it changes nothing. This PR also copies `main`'s 1.1.4 section into `CHANGELOG.md` and drops the identical entries from `[Unreleased]`.
