# Night shift

One orchestrator session, on Sonnet, assigns and records; implementers write the code and a reviewer merges it. The roles, timetable and caps are in the [mandate](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/AUTOPILOT_MANDATE.md) §§ 2 to 4, the steps in the [executor routine](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/EXECUTOR_ROUTINE.md), and the caps in force in [budget.json](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/budget.json).

## Limits are enforced by code

The orchestrator's own sense of time and money is not the control (`T-220`, `T-221`).

- Once the shift has started, `scripts/start-shift.sh` gives unlabelled tickets a status ([Tickets and gates](Tickets-and-gates)). A failure there is printed and the shift goes on. `--dry-run` and `--pick` never write (`T-826`).
- `scripts/start-shift.sh` writes the shift file. It refuses a checkout whose hooks, scripts, budget or limit code differ from `develop`, because the hooks that enforce a shift run from that checkout.
- A hook then limits lanes and spend, and stops new work and code edits as the deadline nears.
- After the deadline the only `bash` script it runs is `scripts/shift-record.sh`: from the primary checkout, as a command of its own, and only while the record script's sources are unchanged since the shift started. The merge command is also let through for a short save window once the record exists, so the record PR can be merged.
- Spend is counted per shift, across the orchestrator and its agents. It is split by ticket only for agents whose prompt starts `Ticket T-###:`, as the routine sets for implementers and reviewers.

## Limits between shifts

Shifts per day and the gap between them are counted from shift records.

- Records are read from `develop` and from unmerged shift and `claude/*` branches. The budget check itself fetches nothing, since it runs inside a hook: `start-shift.sh` fetches first.
- A record that can't be parsed stops the next shift, because a skipped record is a limit not applied. One found only on a branch untouched for a day is warned about instead, so a leftover can't stop every later shift.
- A shift that crashes before pushing anything leaves no trace for a later cloud session. The morning report saying there is no record is what surfaces it.

## Plans are made by day

`T-942`: in the first recorded shifts more than half the cost was tied to no ticket, mostly an Opus orchestrator. Scripts and hooks already pick tickets, enforce limits and control merging, so Opus is needed for the plans, not for running the night. The `planner` writes them by day (`/plan-next`, which `/ungate`, `ticket-writer` and a daily scheduled task call) and a shift picks only planned tickets.

A plan made by day can be overtaken by later merges. When a file it lists has changed since it was written or last checked, the pick says `check first` and the `planner` reads it against the code before anyone builds it. The same goes for a shallow clone that can't be deepened: the picker says the age is unknown rather than guess.

A plan can also prove wrong during the build, or a ticket fail two review rounds: the `planner` then re-plans against the stated gap or findings. When a plan needs a decision before any code exists, it is deleted, so that it is written again after `/ungate` and not built as it was. The steps are in the mandate § 4.

## Supervised work between shifts

The interactive banner keeps a ticket out of new picks. A separate `recovery` line protects unfinished pilot work from the usual draft and red-CI rules (`T-1050`). The picker reads the open ticket author's issue, its `M-CODEX-PILOT` milestone, banner, `status:in-progress` and declared branch. It checks origin and open same-repository PRs into `develop`. A note, age or CI result cannot transfer ownership.

The picker checks the ticket ID on standard branches and on the `claude/t-<number>-<slug>` cloud fallback. If two tickets name the same branch or the ID is missing or inconsistent, it reports `defer`. Every matching ticket's planned files remain reserved alongside the diff. Leave the work with the owner until the conflict is resolved.

- **Resume** only your session's verified claim. Compare the live issue and its `Branch:` with the last handoff, fetch the branch and compare the remote head SHA with the handoff and local worktree. If a draft exists, also verify its number, author, repository, branch, base, draft state and head SHA. If any evidence is missing or conflicts, defer to the owner. Never infer consent from a stale draft.
- **Review** starts when the owner marks the matching PR ready. Hand the exact head to an independent Claude reviewer. Keep the claim through review and return fixes, including red CI, to the owner. Verify the new head after each push. The [usual approval and merge rules](Review-and-merging) still apply.
- **Finish** by verifying the PR merged into `develop` and its `Closes #N` issue closed as completed. Follow [the issue closing procedure](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/TICKET_SPEC.md#tickets-as-github-issues) if it remains open.
- **Release abandoned work** only after explicit owner handoff. Account for any draft and branch first, preserving needed work and confirming the agreed closure and branch removal. For a return to the queue, replace only `status:in-progress` with `status:ready`. Keep the banner and other labels and read back every status change. A blocked ticket follows the [Blocked Protocol](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/BLOCKED_TEMPLATE.md) instead.

## Picking tickets

`scripts/start-shift.sh --pick` chooses, and its skips are final (`T-220`).

- A ticket with no plan is skipped; `--plan missing` lists those instead. Before a ticket has a plan, its files are taken to be its context files minus reference documents. That over-counts, so it skips too much rather than too little. `--pick --ref <plans branch>` checks again with the plan's files.
- A ticket has a migration if its files include the database schema or a migrations folder. The word "migration" in its text doesn't count.
- A merged PR releases what waited on its ticket at once, without waiting for any bookkeeping.

Where tickets come from: [Tickets and gates](Tickets-and-gates). What happens to the PRs: [Review and merging](Review-and-merging).
