---
name: ungate
description: Resolve one open gate-stub (the lowest Rank, or the one Alex names) in Docs/tickets/gated/ — an interactive session with Alex to make the 🎨/🧠 decision it's blocked on — then generate real tickets into the automated pipeline and clear anything waiting on it. Invoked as "/ungate" or "/ungate G-###".
---

# Ungate

Resolves exactly one gate-stub under `Docs/tickets/gated/`. This is an interactive-session skill, run with Alex present — never picked up by the automated nightly executor, since the whole point is that a 🎨/🧠 decision needs Alex, not an agent guessing. Sonnet is fine for this by default, same as everything else; switch to a heavier model yourself if a specific gate's decision warrants it. Where `ticket-writer` turns a resolved milestone task into tickets, `/ungate` turns an *unresolved* gate into a resolved one, then does the same ticket-drafting `ticket-writer` would have done at the time, now that the decision exists.

With `ticketSource: issues` (`Docs/tickets/budget.json` on `origin/develop`), gates and tickets are GitHub issues: follow `GATE_SPEC.md` § "Gates as GitHub issues" and `TICKET_SPEC.md` § "Tickets as GitHub issues" wherever a step below names a file, folder, number or move. The open gates are the ticket author's open issues labelled `gate:`; the step 5 sweep reads their bodies and the open tickets'. No milestone line is tagged: the issue's GitHub milestone replaces the tag.

**Every ticket this run files or promotes gets a `status:` label. A shift never picks a ticket without one.** Where a step below says `queue/` or `backlog/`, the label is `status:ready`, including a ticket that waits only on another ticket (record that as a `blocked by` dependency). A ticket that waits on another open gate gets `status:gated` and its `Gated on:` line. When Alex says to hold the ticket, it gets `status:parked` instead, with the reason in its body; say so in the step 10 report. Before reporting, read back each ticket's labels from GitHub.

## Inputs you need before starting

1. `Docs/tickets/gated/*.md` — list it (step 1 picks one). If empty, report `NO_GATE_OPEN` and stop; do not read anything else.
2. `Docs/tickets/GATE_SPEC.md` — the format you're reading and (at the end) rewriting. Its "Claiming a number" section is the canonical claim-**by-push** convention every gate-stub filer — `ticket-writer` step 3, the executor's `EXECUTOR_ROUTINE.md` Step 3, and this skill's own ticket-drafting path below (step 4) — follows to keep two concurrent sessions from computing the same `G-###`/`T-###` (with `ticketSource: files` only).
3. `Docs/tickets/TICKET_SPEC.md` — the format for whatever ticket(s) this resolution produces.

## Procedure

0. Create this session's own worktree for the gate-resolution branch — never cut it in the shared primary directory (`Docs/IMPLEMENTATION_NOTES.md` § T-069/T-070): `git fetch origin develop && git worktree add tmp/worktrees/<gate-slug>/ -b gates/<gate-slug> origin/develop` (e.g. `gates/g-004-ocr-approach`), then `cd` into it. Docs-only (plus a mockup, for a 🎨 gate) — PR'd into `develop` like ticket-creation branches, using a distinct `gates/*` prefix for the same reason `tickets/*` is distinct from `feat/*`: a `git branch -a` scan should show gate-resolution PRs apart from both ticket-planning and ticket-implementation PRs at a glance. Only where the branch is cut has changed — the `gates/*` prefix itself is unchanged.
1. Take the gate Alex names. Otherwise take the lowest `Rank:` number (`grep -H '^Rank:' Docs/tickets/gated/*.md`), per `GATE_SPEC.md` § Lifecycle. Never skip to another on your own.
2. Read the gate-stub in full, then exactly its `Context files:` list. Read the `Blocks:` field to know which milestone tasks and/or tickets are waiting.
3. Work the `Open question:` to an actual decision, together with Alex. This is the reason the gate exists — do not invent an answer and do not proceed past this step without one. The doc's recommendation is not a decision.
   - **🎨 gate**: produce (or confirm an already-drafted) mockup at `Docs/mockups/<view>/` (index.html + screenshot.png + NOTES.md), per the usual mockup convention. The mockup *is* the resolution — once it exists, the gate is cleared the same way a ticket referencing a mockup is never visually gated (`AGENTS.md`).
   - **🧠 gate**: record the decision and its rationale in this conversation plainly enough to draft real Scope/Exit-condition fields from it. If Alex isn't ready to decide this session either, stop here — leave the gate-stub untouched in `gated/`, report `G-### still open — <why>`, and do not proceed to step 4.
4. Now that the decision exists, resolve every consumer named in `Blocks:`:
   - **A `backlog/` ticket already exists with `Gated on: G-###`** (this gate-stub's own id): finalize its Scope/Out-of-scope/Exit-condition using the new decision, delete the `Gated on:` line, and `git mv` it to `queue/` — unless it *also* carries an unresolved `Blocked on:`, in which case leave it in `backlog/` with only `Blocked on:` remaining. On the milestone doc, strip the `, Gated on: G-###` suffix from that task's tag, leaving just `(T-###)` (`TICKET_SPEC.md`'s "Milestone-doc annotations").
   - **No ticket exists yet for a named milestone task**: draft it now, following `.claude/skills/ticket-writer/SKILL.md`'s procedure (including, with `files` only, its claim-then-draft numbering step — commit **and push** a placeholder `T-###` file the moment the number is chosen, before drafting the rest — a commit alone doesn't count, since this session works in its own worktree per `T-069`) and `TICKET_SPEC.md`'s format exactly (same sizing rule, same field discipline), landing it in `queue/` or `backlog/` as that procedure dictates. Replace that task's `(Gated on: G-###)` tag with `(T-###)` on the milestone doc — same tagging obligation `ticket-writer` itself has when it drafts a ticket.
5. **Sync safety net** — independently grep all of `backlog/`, `queue/`, and `in-progress/` for `Gated on: G-###` (this gate's id), including any match `Blocks:` didn't already name. Clear every one the same way as step 4. Also grep every milestone doc for a `(Gated on: G-###)` tag with this same id — clear it the same way (strip the suffix if a `(T-###)` tag is already present alongside it, or replace it with a freshly drafted ticket's `(T-###)` if not). Do not assume `Blocks:` was exhaustive — `GATE_SPEC.md`'s "Keeping tickets and gates in sync" treats this sweep as the actual guarantee, not the `Blocks:` list.
6. Put the outcome on the `Docs/wiki/` page the decision affects, as `GATE_SPEC.md` § "Lifecycle" says. That section also covers an area with no page yet, where a pointer goes in `Docs/implementation-notes.d/<gate-slug>.md` instead.
7. Append `## Resolution (<date>)` to the gate-stub recording the decision and its rationale, then `git mv` it from `Docs/tickets/gated/G-###-slug.md` to `Docs/tickets/gated/resolved/G-###-slug.md`.
8. Commit the branch's changes. Do not open a PR by hand-waving — same as `ticket-writer`, this is docs-only (plus a possible mockup) work, PR'd into `develop` (`Docs/tickets/COMMANDS.md` § "GitHub calls") through the normal review flow.
9. Only once the gate PR from step 8 has merged, run `/plan-next` for the ids of the tickets you filed or promoted (`.claude/commands/plan-next.md`): until then the picker skips those sharing a file with it. The picker leaves out those that can't start yet; name them in the report. If the PR hasn't merged by the end of this session, don't run it: your report gives Alex the exact command to run after the merge, `/plan-next T-### T-###`, with the ids.
10. Report back: the gate id and its resolution, every ticket created or promoted (and where each landed), every milestone task line whose tag was updated (`(Gated on: G-###)` → `(T-###)`, or the suffix stripped), any `Gated on:` reference the step-5 sweep caught that `Blocks:` had missed, and whether any other open gate-stub remains for a future `/ungate` run.

## What this skill does not do

- Does not implement any application code — this is a planning-shaped session, same as `ticket-writer`, not an execution one.
- Does not resolve more than one gate per invocation. Run `/ungate` again for the next one.
- Does not touch `Docs/mockups/` beyond producing/confirming the asset for the gate it's actively resolving.
- Does not promote a ticket whose *other* dependencies (a separate `Blocked on:`) aren't yet clear — clearing `Gated on:` is not the same as clearing everything.
- Does not invent a decision Alex hasn't actually made. A session that can't reach a decision ends with the gate-stub still open, not a guessed answer forced through to unblock the pipeline.
