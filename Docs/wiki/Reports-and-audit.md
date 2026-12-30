# Reports and the Sunday audit

## Shift record and morning report

Each shift writes a record, and a separate routine emails Alex from it, so a crashed shift still produces a report. What the email says is in the [morning report routine](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/MORNING_REPORT.md).

- The writer and the fact gatherer live in `packages/ci` and import the record format from `packages/core`, which may not import `ci` (`T-221`).
- A PR is offered for merging only when a passing verdict names its head commit, its checks are green and the must-approve guard could be run on it (`T-221`, `T-735`).
- The record can't close before the deadline while a review finding has no ticket. The verdict's `Filed:` and `Not filed:` lines count first. Beside them, only a ticket they don't name counts from `--filed`; its `none:` reasons count only for a verdict with no lines, so no finding is covered twice (`T-825`). `--filed` also closes a verdict whose count can't be read. One `--filed` entry covers one finding, so a ticket covering two takes a second entry with a reason. `--filed` doesn't make a PR ready: that takes the lines in its verdict. A review with notes and no `Open findings:` line needs at least one, so a missing count can't read as zero.
- The record's title goes through a file, `tmp/shift-title`, which `git commit -F` and `gh api -F title=@…` read with no command substitution.
- The record holds only how many private tickets `--security-finding` named (null when that can't be checked; older records hold a boolean), and never their numbers (`T-824`).
- The morning report asks for a release while an open private ticket's merged PR has no `develop` to `main` PR merged after it, labelled `awaiting-release` or not; a labelled one whose PR can't be found keeps being asked about.
- A question for Alex stays until it is answered: `--ask` takes only the id of an open gate or `status:owner` ticket, and the report lists every open `status:owner` ticket daily, those holding up a P0 or P1 first. An asked gate is listed as the next decision; while it isn't that one, it is listed as the ask only while its shift record is inside the report's window, and then counted under "more waiting". An ask that couldn't be confirmed is marked so and still listed. After the deadline, when nothing can be filed, free text is kept and noted under Problems (`T-826`).
- All the strategy docs waiting for a decision count as one item, or the email would rarely say "Nothing needs you".

## Watchdog

A daily GitHub Actions run, apart from Claude's scheduler, checks that the routines ran (`T-828`): a shift record on `develop` and a sent email, each from the last 26 hours, and, once there has been an audit, an audit report dated within 8 days. A check that can't be read counts as missing, with its reason. A refused shift's record counts, as the morning report covers it. A record, report or send dated more than an hour ahead never counts and doesn't hide a real one; when nothing else is recent, the reason names it.

- While something is missing the run fails, which GitHub emails about, and one issue is opened or commented on. The issue is closed on recovery. Only an issue with its title and opened by `github-actions[bot]` counts as that one.
- The email leaves its trace in the closed issue "Morning email log" (#953): one line, `Last sent: <UTC time>`, overwritten after a confirmed send. It says nothing about the report, and is trusted only when the ticket author opened it.
- It doesn't restart a routine. Code: `packages/ci/src/routine-watchdog.ts`.

## Sunday audit

A weekly routine that only files tickets: see the [audit routine](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/QUALITY_ROUTINE.md) and [`/quality-audit`](https://github.com/AWM-Development/QuestLog/blob/develop/.claude/commands/quality-audit.md).

- `/simplify` works on a diff, so the audit shows it one directory's changes as staged changes, then takes the diff against the end commit to get only what it edited (`T-682`).
- The audit worktree is made locked, so it can't be reaped under a running audit. Its setup is one chained command, so a failed `worktree add` can't install into a leftover one (`T-682`, `T-788`).
- A finding whose ticket was closed as not planned is not filed again, matched on the issue body's file and problem. One closed as completed doesn't count: the problem may be back (`T-788`).
- Without an agent tool, `/simplify` runs as one pass in the same context, which counts as run. If it can't run at all, the check is recorded as not run; reading the diff doesn't count (`T-682`).
- Flaky tests and performance left over from the last run go before `/simplify`, so the time limit can't push them out every week. `/simplify` debts are kept per directory: restarting a whole check under a per-run directory limit would never clear the first range (`T-683`).
- The history check is ancestry, not `git cat-file -e`: a shallow checkout can fetch one commit without the history between (`T-683`).
- An earlier record PR is matched by author, then by branch or, on a `claude/*` branch, by title (`T-683`).
