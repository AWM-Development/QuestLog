# Review and merging

A reviewer with no memory of the implementation judges each PR by [REVIEW.md](https://github.com/AWM-Development/QuestLog/blob/develop/REVIEW.md) and merges it through `scripts/merge-pr.sh`. The merge conditions and the list of PRs that wait for Alex are in the [mandate](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/AUTOPILOT_MANDATE.md) § 6.

## The approval

(`T-910`) When the head's verdict passes, with no blocking finding and a ticket or reason for every other open one, `github-actions[bot]` approves that commit. Every PR is opened as Alex's user, which GitHub won't let approve its own PR, so the workflow `review-approval.yml` does it, from `develop`'s copy of the code, by the same two checks the merge script uses.

- It means the review passed on that commit, nothing more. It is not CI, and it doesn't clear the must-approve list: such a PR is approved too and still waits for Alex.
- Nothing requires it. Branch protection asks for no approval, and `scripts/merge-pr.sh` doesn't look for one.
- A push dismisses it, and the new head is unapproved until reviewed. A person's review is never touched.
- Without an approval after a verdict, one bot comment says why, edited in place.
- It covers only open PRs into `develop`, from this repository, by the `ticketAuthor` in `budget.json`, whose comments alone hold verdicts.
- It runs on a comment naming a `Reviewed commit:` and on a push. The run stays green when something fails, since a failed check on the head would stop a merge; the reason is a warning on the run.

One-time setting, by Alex: Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests". While it is off the bot comment says so, and merging works as before.

## The review worktree

(`T-801`) A reviewer runs a PR's head in a worktree of its own, on `develop`'s agent files, and reads the PR's own agent files with `git show`. The reviewer checks the worktree's agent files match develop's. If preparing the worktree fails at the commit of those files or just before it, the block puts it back to the head, so the next review can reap it. Screenshot copies from earlier runs are cleared first. The steps are in [reviewer.md](https://github.com/AWM-Development/QuestLog/blob/develop/.claude/agents/reviewer.md) item 4.

## The merge script

(`T-218`)

- It runs its own logic and the must-approve guard from a fresh checkout of `origin/develop`, so a PR can't change what judges it. The guard reads git objects only; the PR's files are never written out.
- The guard counts as passed only when it prints its pass line, since `pnpm --filter` with no match also exits 0.
- The required checks are a fixed list, `EXPECTED_CHECKS` in `packages/ci/src/merge-pr.ts`, which a test keeps equal to the jobs of `ci.yml` and `human-list.yml`. A PR that renames one can't be merged by the script, which still looks for the old name. Any other GitHub Actions check on the commit that failed or hasn't finished, the UI tests for example, also refuses the merge. A skipped check that isn't on the list is ignored.
- A passing verdict isn't enough with open findings (`T-825`): the head's latest verdict needs a `Filed: T-###` or `Not filed: <reason>` line for each, below its `Open findings:` count, so that a finding quoting one isn't taken for it. A named ticket must be an issue by the ticket author; if the issues can't be read, it is unconfirmed and the merge is refused. A plain `PASS` needs no lines. The morning report and the shift record apply the same check before offering a PR to Alex.
- With several verdicts on the head, the latest decides: a reviewer posts the findings, then a second verdict on the same commit with the lines. Merging and readiness count only the head's own verdict. A `Ready to merge:` marker is no verdict: it passes a commit only beside a passing one.
- A count that isn't a plain `Open findings: <n>` can't be read, and then the PR isn't ready whatever lines follow.
- Naming a ticket needs `ticketSource: issues`. With tickets as files the merge script confirms none; the shift record checks its own list of files.

## After a merge

`scripts/watch-dev.sh` waits for dev's `/health` to report the merge commit, then starts the smoke test itself, because the run that the push started may have tested the old code. It answers "healthy" or "failed" only when the run can be tied to the merge; otherwise "unknown", with no revert steps (`T-218`).

## Waiting for Alex

A PR on the must-approve list is not a failed run (`T-693`): the guard's step never decides the job, and the step after it fails if the guard gave no outcome or the commit status couldn't be set. The commit status it sets is for the PR page. Once Alex adds the label, a reviewer can merge the PR with the script.

The morning facts and the shift record don't read that status. Like the merge script, they run `develop`'s guard for each PR (`T-735`), from their own clean checkout. A PR the guard can't check is "not ready", and the morning report lists it as unknown rather than saying nothing needs him. The git, install and guard calls have time limits, so a hung one can't stall a record.

## What the list holds back

Alex is asked to approve only PRs that can lose data, open access, break an MCP tool or change the rules for merging (`T-827`). The [mandate § 6](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/AUTOPILOT_MANDATE.md#prs-that-wait-for-alex) lists the protected paths, including Codex controls and project skills (`T-1051`). Everything else merges on a passing review, including the other guards and scripts, Claude commands and skills, the ticket and gate specs, and build and dead-code config.

- Paths are listed one by one, so a new file waits only if a pattern there names it. Patterns are written in lower case and match a path without regard to case. A test walks the imports of `human-list-guard.ts` and `merge-pr.ts` and fails when one of them isn't listed, so a new import is added to the list in the same PR.
- Settings the merge and approval steps load are held too: Claude Code's, `tsx`'s and pnpm's.
- `packages/ci/package.json` is held whole. In any other `package.json` only some scripts count: the guard's own, and those pnpm runs without being asked. In the root's, `pnpm`, `packageManager` and `resolutions` count too, and in `packages/core/package.json` its `tsx` entry. The other scripts, and the other dependencies, merge on their own.
- Only packages in the root's `pnpm.onlyBuiltDependencies` run install scripts. pnpm doesn't say when it skips one. Adding a name waits for Alex.
- A `pnpm-lock.yaml` entry waits when it isn't in the form the guard expects and the base doesn't already have it. That includes one indented a level too far, or with a quote or bracket left open. A test reads the repo's own lockfile, so it shows when a new pnpm writes a new form (`S-9`).
- The scope guard, not this list, holds a ticket branch to its committed plan.
- The MCP contract test clears only when it gains new tools that publish no input. That they take none is checked by the test itself, by asking the running server.
