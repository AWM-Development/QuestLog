# Tickets and gates

Open tickets and gates are GitHub issues; plans are files in the repository. The fields, labels and steps are in the [ticket spec](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/TICKET_SPEC.md) § "Tickets as GitHub issues" and the [gate spec](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/GATE_SPEC.md).

## Why

Decided in [G-059](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md): hand-claimed numbers collided and finished work was invisible on GitHub. Plans stay in the repository because CI holds a PR to its plan, and an agent acting as Alex's GitHub user could otherwise widen its own file list with no review. Built in `T-246` to `T-253`.

The import script that made the issues from the old files is spent (`T-247`). Never run it again: it lets the old files win, rewriting, closing and reopening issues to match them (`T-253`).

## Whose text counts

The repository is public, so anyone can open an issue.

- Only the ticket author's issues are tickets, and only their text is passed on to reports, records and the ticket board (`T-248`, `T-250`, `T-251`). Reports and records put titles on one line, because the report is emailed.
- An open blocker holds a ticket whoever opened it, but another login's is named by its issue number, never by the id in its title (`T-251`).

## How an issue reads

- Labels are `<kind>:<value>`. A missing label reads as unset. Two of one kind are an error that fails the whole listing (`T-246`).
- The picker reads a ticket as a heading with its id and title, a model line from the label, the issue body up to any `## Plan`, then the committed plan (`T-248`).
- A plan's `Checked:` line names the `develop` commit it was last read against, so an unchanged plan isn't sent back to the `planner` every night ([Night shift](Night-shift), `T-942`).
- A gate issue is skipped as a gate. A title without a `T-###` gets `T-<issue number>` as its id; issue numbers were already past the last ticket number, so none collides (`T-253`).
- A blocked ticket's report goes in `Docs/tickets/reports/` and the `status:blocked` label carries the state. It doesn't go on a `feat/` branch, where CI would check it against the shipped-ticket report's headings (`T-252`).

## No ticket without a status

The picker skips a ticket with no `status:` label every night, and nothing reported it, so one could stall unnoticed. A missing label is now a fault (`T-826`).

- `status:owner` is work only Alex can do, and `status:parked` is work set aside on purpose.
- A shift repairs what it can once it has started. It reads only the body, and leaves alone anything it can't tell, including a ticket with the NOT ELIGIBLE banner that doesn't say "Only Alex", one that mentions `Gated on`, and one whose `Blocked on` isn't a line of ids, bare or with the ticket spec's "must be merged into develop first". It looks for both names in the raw body, so that nothing is stripped away before the search. The picker's own parsers miss the bold and heading forms, so a wrong `ready` there would run the ticket.
- A dependency goes on before `status:ready`, so a failed call can't release a ticket early.
- The repair, the daily owner list and the record's no-status line cover this repo's issues only. A private ticket is never labelled or listed by them.

## Security tickets

The repository is public, so a finding's ticket lives in a private one and only its number is named here (`T-824`; the rule is in the mandate § 6).

- The id comes from the issue number, never the title, and a public title starting `S-` never makes one.
- The picker prints only id, priority, model and whether there is a plan. A path shared with a private ticket isn't named, and a plan that can't be parsed is skipped without the parser's message, which quotes it.
- An `awaiting-release` issue counts as finished for the picker and the tickets blocked on it, but stays open, so the morning report counts it.
- A private repo that can't be read reads as unknown, never none: the picker still picks this repo's tickets and the record is still written.

## The ticket board

The board is part of the observability dashboard, which Alex retired in [G-051](https://github.com/AWM-Development/QuestLog/issues/663): its data had stopped, and GitHub issues and the morning email cover its job. `T-946` removes it. Until then it works only when run locally.

The board reads issues too (`T-251`). It asks for blockers only of `status:ready` issues, one call each, and moves one with an open blocker to the backlog column with "blocked on" set. Issues of other statuses show none. It repeats the id and label rules of `packages/ci`, which product code may not import.

The budget config parser is in its own file, `packages/core/src/usage-capture/budget-config.ts`, so the server can import it. `budget-guard.ts`, `capture-usage.ts`, `start-shift.ts` and `shift-limits.ts` beside it end in a run-as-script check that is true inside the server's single-file bundle, so importing one makes the built server exit at startup. Source-run tests don't show this: start the built `dist/main.js`.

## When GitHub can't be read

The shift record is still written (`T-250`): issues are tried twice, then every unmerged ticket's outcome is unknown and a "Blocked tickets unknown" line appears under Problems.

A record or email quotes little of a failure, because an error message can repeat issue text (`T-258`, `T-261`): the first line of a failed `gh` or `git` command's error output, with tokens and URL credentials removed, a message the code itself wrote to be shown, or a fixed phrase. A call that timed out names the limit that applied. A must-approve guard that couldn't run is quoted by the first line of its error output that looks like an error (`T-735`).
