# Review and merging

A reviewer with no memory of the implementation judges each PR by [REVIEW.md](https://github.com/AWM-Development/QuestLog/blob/develop/REVIEW.md) and merges it through `scripts/merge-pr.sh`. The merge conditions and the list of PRs that wait for Alex are in the [mandate](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/AUTOPILOT_MANDATE.md) § 6.

## The merge script

(`T-218`)

- It runs its own logic and the must-approve guard from a fresh checkout of `origin/develop`, so a PR can't change what judges it. The guard reads git objects only; the PR's files are never written out.
- The guard counts as passed only when it prints its pass line, since `pnpm --filter` with no match also exits 0.
- The required checks are a fixed list, `EXPECTED_CHECKS` in `packages/ci/src/merge-pr.ts`, which a test keeps equal to the jobs of `ci.yml` and `human-list.yml`. A PR that renames one can't be merged by the script, which still looks for the old name. Any other GitHub Actions check on the commit that failed or hasn't finished, the UI tests for example, also refuses the merge. A skipped check that isn't on the list is ignored.

## After a merge

`scripts/watch-dev.sh` waits for dev's `/health` to report the merge commit, then starts the smoke test itself, because the run that the push started may have tested the old code. It answers "healthy" or "failed" only when the run can be tied to the merge; otherwise "unknown", with no revert steps (`T-218`).

## Waiting for Alex

A PR on the must-approve list is not a failed run (`T-693`): the guard's step never decides the job, and the step after it fails if the guard gave no outcome or the commit status couldn't be set. The commit status it sets is for the PR page. Once Alex adds the label, a reviewer can merge the PR with the script.

The morning facts and the shift record don't read that status. Like the merge script, they run `develop`'s guard for each PR (`T-735`), from their own clean checkout. A PR the guard can't check is "not ready", and the morning report lists it as unknown rather than saying nothing needs him. The git, install and guard calls have time limits, so a hung one can't stall a record.

## What the list holds back

Alex narrowed the list after two shifts in which it held far more than the target of about one PR in five.

- A new script in `packages/ci/src/` controls nothing until something runs it. It is judged by what else changes: use from a guard, hook, workflow or existing `packages/ci` file holds the PR by itself, and a change to any existing file in `scripts/` keeps the new script on the list. Once merged, any later change to it is held.
- Only plain `.ts` files directly in that folder qualify: a config file, a `.js` beside a `.ts`, or a folder with an index can take effect with no existing file changing.
- A new test runs in CI at once, as one in any other package does, so it is not held.
- `knip.jsonc` clears only for an entry naming a script the same PR adds. The guard compares both the parsed config and its text, because knip's own parser reads comments and braces differently. Such an entry hides an unused script from the dead-code check, so review has to catch that.
- The MCP contract test clears only when it gains new tools that publish no input. That they take none is checked by the test itself, by asking the running server.
