# T-707 — Two guides still skip the wiki

**Outcome:** shipped
**Branch:** chore/m-autopilot/t-707-docs-name-the-wiki
**Diff:** 2 files changed, +8/-8 lines (Docs/README.md, Docs/DEVELOPMENT_GUIDE.md)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Seven lines in `Docs/README.md` and `Docs/DEVELOPMENT_GUIDE.md` now point readers to the wiki rule in `AGENTS.md` § "Wrap-up files" instead of telling them only to write an `implementation-notes.d/` fragment. `Docs/README.md` "Last Updated" is set to 2027-01-02. No rule text was restated.

## Test evidence

Docs-only change, no new test (per plan).

`grep -n "implementation-notes\|implementation note" Docs/README.md Docs/DEVELOPMENT_GUIDE.md` after the change: every line that tells a reader to read or write a note names the wiki or `AGENTS.md` § "Wrap-up files", except the two lines the plan leaves alone (see Exit condition check).

`pnpm lint`: 9 successful, 9 total (turbo, cached).
`pnpm typecheck`: 9 successful, 9 total.

CI guards, run as `scripts/ci-run.sh <guard>` with `BASE_BRANCH=develop`:
- gate: passed
- scope: passed
- report: passed
- duplicate: passed (607 files)
- boundary: passed (560 files)

red-check and human-list were not run (orchestrator-owned guards).

## Exit condition check

- Tests, typecheck and lint: green as above (no tests changed).
- Every line in the two files that tells a reader to write or read an implementation note names `Docs/wiki/` or points to the rule: checked by the grep above. Lines in the plan's list are updated.
- Residual, not in the plan's list and left unchanged:
  - `Docs/DEVELOPMENT_GUIDE.md` line 458 (component doc comments) says to "collapse that into one implementation note plus a pointer".
  - `Docs/README.md` line 34 (`IMPLEMENTATION_NOTES_ARCHIVE.md` bullet), which the plan keeps on purpose.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Tight run. The plan named exact lines and replacement wording, so no searching was needed beyond locating the lines.

**Retry log:** 0 retries.
