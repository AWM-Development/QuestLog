# CI checks

What CI holds a PR to beyond build, lint, types and tests. The guards named in `scripts/ci-run.sh` run from the base branch's copy, once it has them, so a PR can't loosen what judges it (`T-217`). Not every check does: the dead-code check runs the PR's own copy, and the doc-sync, migration, mockup and notes checks are inline in `ci.yml`.

## Scope

A ticket branch may change only the files in its plan's "Files in scope", plus the ticket's own ticket file, report, cost report, changelog and note fragments, a newly filed gate stub, `pnpm-lock.yaml` beside a `package.json` in scope, and a milestone box tick. The plan is read from the base branch, so widening it takes a change on `develop` (`T-217`). With tickets on GitHub, a ticket branch with no plan there fails.

A branch whose name looks like it names a ticket but isn't `t-###-` also fails, or a typo would drop its plan. `parseFilesInScope` and `inScope` in `packages/ci/src/plan-scope.ts` are the one reading of the list: reuse them.

Because of this, a plan is merged before its ticket's PR, in a PR of its own: usually by day, from `/plan-next` (`T-942`). A shift merges only the plans it had to correct or remove, or re-planned mid-build, before those tickets start or resume, and puts its record on a second branch (`T-220`).

## Gates, blockers and plans

With tickets on GitHub (`T-249`), the guards read `ticketSource` from the base branch.

- The gate check judges a ticket branch by the ticket author's issues only. It fails if there is none, if GitHub can't be read, or if it isn't told the head branch.
- A blocker is open if its issue is. Where the ticket author has an issue of that number, only theirs counts, so someone else's title can't reopen a closed blocker.
- A branch with a letter suffix (`t-104b-…`) finds no issue, since titles are read as digits only.
- A label or edit on a closed PR leaves a skipped `Human-list guard` check, which the merge script counts as failed. A PR reopened at that commit likely needs a new commit before the script merges it.

## Duplicates

The duplicate check is our own and line-based, with no dependency (`T-217`). Blank lines, comments and imports don't count, and it doesn't see a copy whose names were changed.

- Each run of lines a PR adds is judged by itself, and must occur more often than at the merge base, so a move or a rename passes.
- It runs only on PRs into `develop`: a release PR carries duplication already accepted.
- Skipped paths are listed in the guard, so no file can skip itself.
- The sizes in `packages/ci/src/duplicate-guard.ts` were tuned by replaying 40 merged PRs: smaller ones flagged mostly setup code.

## Import boundaries

A new exception to the boundary check merges in its own PR before the import that needs it (`T-217`).

## Changelog, notes and wiki

- Each ticket writes its own changelog file, and `scripts/fold-changelog.sh` cuts them into a release, together with anything under `[Unreleased]`. It stops on a heading that is already in `CHANGELOG.md`, so a failed delete can't duplicate entries; follow-up work on a released ticket needs a slug-named file (`T-212`).
- A change to services, schema, routers or the AI layer needs a wiki page or a note. That check is inline bash in `ci.yml`, and `write-obligation.test.ts` extracts and runs it, so renaming the step or changing its indentation breaks the test (`T-212`).
- The wiki is written in `Docs/wiki/` and only published to GitHub, and a settled gate's outcome goes on its page, because agents act on this text unattended: it needs the same review as code. Decided in [G-061](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-061-github-wiki-knowledge-base.md). See [Page format](Page-format).

## Release check

`E2E Release Check` runs the `*.e2e.test.ts` tests against the real vendor APIs, on a push to `main` and by hand. It calls paid APIs, so it runs on no PR. A release PR is offered only with a passing run on the commit it would release (`T-829`; [the mandate](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/AUTOPILOT_MANDATE.md) § 6).

- A run tests the commit it was started on, which is where its result is recorded.
- It fails before the tests if the Voyage key is empty, because they skip themselves without one and the run would pass.
- A push whose head commit message holds `[skip ci]` starts no workflow, this one included, and a squash message keeps the lines of the commits it squashed.
- The morning report reads the checks of `main`'s head commit: a failure stays listed until a later run of the same name passes (but re-running the failed run itself hides it until the re-run finishes), and a commit with no run of the release check is listed too.

