# T-821 — Implementers push code before its docs, so CI fails

**Outcome:** shipped
**Branch:** chore/m-autopilot/t-821-docs-with-first-push
**Diff:** 4 files changed (implementer.md 3 lines; changelog fragment and this report are bookkeeping)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`.claude/agents/implementer.md` now ties `Docs/changelog.d/T-###.md` and the wiki page or note to the first push that contains code, and Finish step 2 asks for those files to be brought up to date with the final code. Both point at `AGENTS.md` § "Wrap-up files" rather than restating it.

## Test evidence

Docs only, no test (per the plan). Checks run: plan grep for `Docs/changelog.d/` in Work and the Finish step 2 names (see PR body); `git diff --name-only origin/develop...HEAD`; `git diff --stat origin/develop -- .github packages/ci` is empty; guards from `scripts/ci-run.sh` (output in the PR body).

## Exit condition check

- Tests, typecheck, lint: no code changed; lint/typecheck run as listed in the PR body.
- "Work" names `Docs/changelog.d/` and ties it to the first push that contains code: line 23 of implementer.md.
- "Finish" step 2 names the changelog, the report and the wiki page or note: line 31.
- `.github/` and `packages/ci/` unchanged: empty diff.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Plan matched the file; no mid-ticket context gaps.

**Retry log:** 0 retries.

## Anything Alex must decide

None.
