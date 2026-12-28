# T-245 — CI runs the UI tests and keeps the screenshots

**Outcome:** shipped
**Branch:** feat/m-web/t-245-ui-screenshots-from-ci
**Diff:** 4 files changed: a workflow, a guide section, a changelog fragment, this report
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A PR that changes `apps/web`, `packages/ui` or `.github/workflows/ui-tests.yml` now runs `test:ui` in CI and keeps the screenshots as the `ui-screenshots` artifact for 14 days, also when the tests fail. The guide says the artifact meets the screenshot requirement.

## Test evidence

No test tier covers a workflow, so the proof is its runs on PR #792. This session has no Docker.

Passing run, commit `861fac1a`, https://github.com/AWM-Development/QuestLog/actions/runs/52329242242 (artifact 18063457704, 506241 bytes, expires 2027-01-11):

```
✓   6 e2e/sources.e2e.ts:28:2 › sources page at 375px (1.2s)
16 passed (43.2s)
With the provided path, there will be 18 files uploaded
```

File list from that run's "List screenshots" step, all under `apps/web/screenshots/`:

```
campaigns-1280.png                 campaigns-375.png                 campaigns-768.png
session-ended-1280.png             session-ended-375.png             session-ended-768.png
sign-in-1280.png                   sign-in-375.png                   sign-in-768.png
sign-in-wrong-passphrase-1280.png  sign-in-wrong-passphrase-375.png  sign-in-wrong-passphrase-768.png
sources-1280.png                   sources-375.png                   sources-768.png
sources-load-failure-1280.png      sources-load-failure-375.png      sources-load-failure-768.png
```

Failing run, commit `9d8e9aef` (an assertion in `apps/web/e2e/campaigns.e2e.ts` broken on purpose, reverted by `861fac1a`), https://github.com/AWM-Development/QuestLog/actions/runs/52328805017:

```
✘   1 e2e/campaigns.e2e.ts:23:2 › campaign list at 375px (21.4s)
3 failed
13 passed (1.2m)
With the provided path, there will be 15 files uploaded
Artifact ui-screenshots successfully finalized. Artifact ID 18063403529
```

The three broken tests stop before their screenshot, hence 15 files and no `campaigns-*.png`.

Lint, typecheck, build and tests: the CI job "Lint · Typecheck · Test" passed on `861fac1a`, as did "Validate workflow files" (actionlint). Not run locally in full.

## Exit condition check

- Tests, typecheck, lint: CI on `861fac1a`, above.
- Job passes on its own PR and the artifact holds the screenshots, the three Sources page ones among them: run 52329242242, above. The names come from the listing of the uploaded directory; the artifact itself was not downloaded, because this session cannot reach its storage host.
- A `Docs/`-only PR skips the job: **not shown**. Deferred to the next such PR.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One extra run: the upload step logs only a file count and the artifact cannot be downloaded from this session, so a "List screenshots" step was added to the workflow to name the files. 0 retries.

## Anything Alex must decide

Alex merges this: it changes CI. The `REVIEW.md` line belongs to T-759. No implementation note: the two non-obvious choices are comments in the workflow.
