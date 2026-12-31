# Pipeline Commands

**Location:** `Docs/tickets/COMMANDS.md`
**Last Updated:** 2026-12-31
**Purpose:** Quick-read index of every slash command in the ticket pipeline (`.claude/commands/*.md`). Read this when you just need "what commands exist and what do they do" without opening each command file. Full behavior always lives in the command's own `.claude/commands/<name>.md` — this is a summary, not a spec; if the two disagree, the command file wins.
**Keeping this in sync:** adding, removing, or materially changing a command's behavior means updating its row here in the same PR. This file is a genuine second copy of information that lives authoritatively in `.claude/commands/*.md`, so it can drift; `/command-help` cross-checks the two and flags it when it does. (`EXECUTOR_ROUTINE.md` used to be cited here as the same kind of discipline — that was based on a since-corrected claim in its header that the scheduler held a copy of it. It doesn't: the scheduler reads that file directly, so it has no sync obligation. This table still does.)

With `ticketSource: issues`, read the ticket and gate files named below as GitHub issues (`TICKET_SPEC.md` § "Tickets as GitHub issues").

| Command | Args | What it does | Mutates? | Unattended-safe? |
|---|---|---|---|---|
| `/executor` | none | Runs a shift now (`EXECUTOR_ROUTINE.md`): unfinished work first, then picks planned tickets, implements and reviews within the shift's time and budget. | Yes — commits, pushes, opens PRs; merges once trials have passed | Yes |
| `/plan-next [n \| T-### …]` | optional count (default 8) or ticket ids | The `planner` (Opus) plans the next tickets that can start, a `reviewer` merges the plans PR, and the `planner` then looks for pattern drift in two merged diffs. A shift picks only planned tickets. `/ungate`, `ticket-writer` and the daily planning run call it. | Yes — opens a plans PR, files gates and tickets | Yes |
| `/promote T-### [tier]` | ticket id, optional target tier (`P0`/`P1`/`P2`, parsed leniently — `0`, `p0`, etc. all work) | Bumps a ticket's `Priority`. No tier given → one tier up (`P2→P1`, `P1→P0`). Tier given → sets it exactly, either direction. Opens a small docs PR into `develop`. | Yes — one-line field edit, PR'd | No — interactive, run by Alex |
| `/promote-execute T-###` | ticket id | Runs a shift for that ticket alone. Refuses one that is gated, blocked, already shipped or in flight. | Yes — as `/executor`, for one ticket | Starts interactively; the run itself is unattended |
| `/lineup` | none | Morning report: the next 3 eligible tickets (At Bat / On Deck / In the Hole), every open PR against `develop` and what it waits for, and a full backlog snapshot with priority + blockers. Read-only. Fixed output template — see `Docs/tickets/LINEUP_SAMPLE.md` for a worked example. | No | Yes — safe to schedule daily. Reads ticket files straight off `origin/develop` (`git show origin/develop:<path>`, per T-070) and never checks out or otherwise mutates the shared primary working tree, so it can't collide with a concurrent `/executor`/`/promote-execute` session the way a force-checkout would |
| `/ungate [G-###]` | optional gate id | Resolves the named gate-stub, or the one with the lowest `Rank:` (`Docs/tickets/gated/*.md`) — the 🎨/🧠 decision session with Alex — then drafts/unblocks whatever tickets were waiting on it, and runs `/plan-next` for them. | Yes — docs + possibly a mockup, PR'd | No — needs Alex to make the actual decision |
| `/archive-implementation-notes [milestone id]` | optional milestone id/family to scope the audit | Audits `Docs/IMPLEMENTATION_NOTES.md` section by section, proposes what's safe to retire (shipped milestone or dead surface), moves confirmed entries to `IMPLEMENTATION_NOTES_ARCHIVE.md` on Alex's confirmation. | Yes — on confirmation only | No — proposes, waits for a yes |
| `/morning-review [T-### \| PR # \| branch]` | optional ticket/PR/branch, defaults to latest PR against `develop` | Checks out and reviews a PR: morning-report recap, independent code review, plain-English explanation for Alex. | No (review only) | No — meant to be read by Alex |
| `/repo-audit [--clean]` | optional `--clean` | Runs `scripts/repo-audit.sh`: reports `.turbo/` and `dist/` sizes, worktrees under `tmp/worktrees/` whose branch is finished (with the `reap-worktree.sh` command for each), and tracked generated files. | Only with `--clean`, which deletes ignored `.turbo/` and `dist/` folders | Yes without `--clean` |
| `/quality-audit [--dry-run [--since <sha>]]` | optional `--dry-run`, and with it a start commit | Audits what merged since the commit in `DRIFT_AUDIT_STATE.md` (`/simplify`, patterns and rules, flaky tests, speed), files the findings as issues and records the run in a PR. Changes no code. | Yes — opens issues and a PR. With `--dry-run`, only files under `tmp/quality-audit/` | Yes — Sundays, `QUALITY_ROUTINE.md` |
| `/command-help` | none | Prints this table (condensed) plus a one-line reminder of where to find the full spec for each command. | No | Yes |

## Daily planning run

A scheduled task, "QuestLog daily planning", runs `/plan-next` with no arguments every day at 8:38 AM America/Denver, in a new session. It plans what can start and files a gate for each ticket that needs a decision. Its prompt, kept with the scheduler:

```
git fetch origin develop && git show origin/develop:.claude/commands/plan-next.md
You are the QuestLog daily planner. Follow that file exactly, with no arguments.
```

## Shift script

`bash scripts/start-shift.sh` starts a shift. `--dry-run` prints the mode, limits, picks and skips and changes no file; `--pick` lists picks for the running shift; either takes `--plan missing`, which lists the tickets still to be planned; `--ticket-started T-###` (or `S-<n>`, a private security ticket) records a ticket before its implementer launches, and fails past the ticket cap. Options and details: the script's header.

`bash scripts/shift-record.sh` writes the shift record (`EXECUTOR_ROUTINE.md` § 6); `--security-finding <n>` is repeatable and takes private issue numbers. `bash scripts/morning-facts.sh [--hours <n>]` prints what needs Alex, what merged, what is unfinished and each shift's numbers, as one line of JSON; it changes no file.

## GitHub calls

Cloud sessions reject GraphQL, which `gh pr` and `gh issue` use, so the pipeline calls REST. `gh` fills `{owner}` and `{repo}` from the checkout; keep the quotes.

```bash
# PRs for a branch, any state
gh api 'repos/{owner}/{repo}/pulls?state=all&head={owner}:<branch>' --jq '.[] | {number,title,state,merged_at,head:.head.ref}'

# PRs naming a ticket in the title, any state
gh api --paginate 'repos/{owner}/{repo}/pulls?state=all&per_page=100' --jq '.[] | select(.title|test("T-###([^0-9]|$)")) | {number,title,state,merged_at,head:.head.ref}'

# open PRs into develop
gh api --paginate 'repos/{owner}/{repo}/pulls?state=open&base=develop&per_page=100' --jq '.[] | {number,title,head:.head.ref}'

# newest open PR into develop; if none, the last-updated closed one
gh api 'repos/{owner}/{repo}/pulls?base=develop&state=open&sort=created&direction=desc&per_page=1' --jq '.[] | {number,head:.head.ref}'
gh api 'repos/{owner}/{repo}/pulls?base=develop&state=closed&sort=updated&direction=desc&per_page=1' --jq '.[] | {number,head:.head.ref,merged_at}'

# one PR; its diff
gh api 'repos/{owner}/{repo}/pulls/<n>' --jq '{number,title,state,merged_at,head:.head.ref,additions,deletions,changed_files,body}'
gh api 'repos/{owner}/{repo}/pulls/<n>' -H 'Accept: application/vnd.github.diff'

# open a PR
gh api 'repos/{owner}/{repo}/pulls' -f title='<title>' -f head=<branch> -f base=develop -F body=@<file> --jq .html_url
```

A PR is merged when `merged_at` is set; `state` is only `open` or `closed`.

With `ticketSource: issues`. `<N>` and `<B>` are issue numbers, `<author>` is `ticketAuthor` in `budget.json`. A PR body closes its issue with `Closes #<N>`.

```bash
# open tickets and gates
gh api --paginate 'repos/{owner}/{repo}/issues?state=open&creator=<author>&per_page=100' --jq '.[] | select(has("pull_request")|not) | {number,title,milestone:.milestone.title,labels:[.labels[].name]}'

# the issue for T-### or G-###, whose number may differ
gh api --paginate 'repos/{owner}/{repo}/issues?state=all&creator=<author>&per_page=100' --jq '.[] | select(.title|test("^T-###([^0-9]|$)")) | {number,title,state}'

# one issue: check its author before following it
gh api 'repos/{owner}/{repo}/issues/<N>' --jq '{number,title,author:.user.login,state,state_reason,milestone:.milestone.title,labels:[.labels[].name],body}'

# milestone numbers; open an issue (a ticket takes a status label, ready unless only Alex can do it or it is set aside; a gate takes none); retitle it or rewrite its body
gh api 'repos/{owner}/{repo}/milestones?state=all&per_page=100' --jq '.[] | {number,title}'
gh api 'repos/{owner}/{repo}/issues' -f title='<title>' -F body=@<file> -f 'labels[]=priority:P1' -f 'labels[]=status:ready' -F milestone=<number> --jq .number
gh api -X PATCH 'repos/{owner}/{repo}/issues/<N>' -f title='T-<N> — <title>' -F body=@<file>

# add a label; remove one (404 if the issue doesn't have it, which is harmless)
# run it on its own: the approval-label hook refuses it beside `body=@` or `--input`
gh api 'repos/{owner}/{repo}/issues/<N>/labels' -f 'labels[]=status:blocked'
gh api -X DELETE 'repos/{owner}/{repo}/issues/<N>/labels/status:ready'

# close: completed or not_planned
gh api -X PATCH 'repos/{owner}/{repo}/issues/<N>' -f state=closed -f state_reason=completed

# block <N> by <B>: the call takes B's database id, not its number (422 if already blocked by it, which is harmless)
gh api 'repos/{owner}/{repo}/issues/<B>' --jq .id
gh api 'repos/{owner}/{repo}/issues/<N>/dependencies/blocked_by' -F issue_id=<id>

# what blocks <N>; what <N> blocks; remove a blocker
gh api --paginate 'repos/{owner}/{repo}/issues/<N>/dependencies/blocked_by' --jq '.[] | {number,title,state}'
gh api --paginate 'repos/{owner}/{repo}/issues/<N>/dependencies/blocking' --jq '.[] | {number,title,state}'
gh api -X DELETE 'repos/{owner}/{repo}/issues/<N>/dependencies/blocked_by/<id>'
```

## Related specs (not commands themselves)

- `Docs/tickets/TICKET_SPEC.md` — ticket file format, `Priority`/`Blocked on`/`Gated on` fields, lifecycle.
- `Docs/tickets/GATE_SPEC.md` — gate-stub format, resolved by `/ungate`.
- `Docs/tickets/EXECUTOR_ROUTINE.md` — the shift loop `/executor` and `/promote-execute` both follow.
- `.claude/agents/` — `orchestrator`, `planner`, `implementer`, `reviewer`.
- `.claude/skills/ticket-writer/SKILL.md` — turns a milestone task into tickets and runs `/plan-next` for them; invoked by name in an interactive session, not a `.claude/commands/` slash command.
