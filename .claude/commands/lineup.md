---
description: Morning report — next tickets up to run, milestone progress + deployed version, open PRs awaiting review, and the full backlog snapshot
---

Read-only report. This command never commits, pushes, promotes, or mutates any ticket file — it only reads `develop`'s current state and GitHub. Safe to run unattended (e.g. as a scheduled morning routine).

With `ticketSource: issues` (`Docs/tickets/budget.json` on `origin/develop`), steps 4 and 6 read issues, not ticket folders (calls: `Docs/tickets/COMMANDS.md` § "GitHub calls"; labels: `TICKET_SPEC.md` § "Tickets as GitHub issues"). A task's ticket is its issue: closed is shipped, or parked if `not_planned`. New tickets have no tag on the task line, so take what remains from the GitHub milestone's open issues. In the snapshot, `queue/` is the open tickets labelled `status:ready` and `backlog/` the other open ones, with blockers from their dependencies and `Gated on:` lines.

## Procedure

1. `git fetch origin develop main` — that's it, no checkout. This command only ever reads ticket files off `origin/develop` (e.g. `git show origin/develop:Docs/tickets/queue/T-###-slug.md`, or `git show origin/develop:Docs/tickets/` to list a directory) and deployed-state files off `origin/main` (step 4 below), following `.claude/commands/promote.md:12`'s pattern — never a working tree, so nothing here ever disturbs a concurrent session sharing this primary directory (`Docs/IMPLEMENTATION_NOTES.md` § T-069).

2. **Build the real candidate order** — run `bash scripts/start-shift.sh --dry-run`. It prints what the next shift would pick, and why it skips the rest; it changes no file.

3. **Label the first 3 picks**, in order: **At Bat**, **On Deck**, **In the Hole**. If there are fewer than 3, say so and give the main skip reasons.

4. **Milestone progress + deployed version** — read this off `origin/main` and `origin/develop`, never the shared primary directory's live state, same discipline as every other step:
   - **Completed milestones:** parse `AGENTS.md`'s task-source line for the milestone docs it marks shipped (today: only `Docs/milestones/MILESTONES_V1_MCP.md`, "v1, shipped"). For each, pull a single-sentence one-liner from the doc's own opening description section (e.g. `MILESTONES_V1_MCP.md`'s "The v1 pivot" section) — not the full prose block. List oldest-first.
   - **Deployed version:** `git show origin/main:package.json`, read the `version` field. Cross-reference `git show origin/main:CHANGELOG.md` for that version's dated section header (`## [X.Y.Z] - YYYY-MM-DD`) to get the promotion date. If no matching dated section is found, report the version alone with an explicit "promotion date not found in `CHANGELOG.md`" note — never leave the field blank.
   - **Next milestone in queue:** parse `AGENTS.md`'s task-source line again for the first milestone doc it marks "in progress" (in the line's own listed order). List that doc's remaining `[ ]` top-level tasks by id and title, reusing `.claude/skills/ticket-writer/SKILL.md`'s "what's next" mode scan logic (skip only `[x]`, not tickets that are drafted-but-unstarted). **Don't trust the checkbox alone** — for each remaining task, resolve its real state from its `(T-###)` tag (per `TICKET_SPEC.md`'s "Milestone-doc annotations"): find that ticket file across `Docs/tickets/{queue,backlog,in-progress,done,blocked,archive}/` and report its actual status next to the task, since a `[ ]` checkbox can go stale once a ticket ships without the milestone doc being updated to match (the same class of drift a ticket's "Definition of done" tries to prevent per-ticket, but nothing currently audits it in aggregate). Concretely:
     - `done/` → flag as **"shipped — checkbox not yet updated"**, not as still-open work; call these out as a separate stale-checkbox count rather than folding them into "remaining."
     - `archive/` → flag as **"parked / superseded — see `archive/`"**; also not counted as open work.
     - `queue/`/`in-progress/` → genuinely next up; show `Priority:` tier.
     - `backlog/` → show its `Blocked on:`/`Gated on:` state (from the ticket file).
     - No `(T-###)` tag at all → **"unticketed"**.
     Report a corrected "N tasks actually remaining" count (excluding shipped/parked) alongside the raw per-checkbox count, so the drift itself is visible. If every task in every in-progress doc is checked off, say so explicitly rather than showing an empty list.

5. **Open PRs** — run `bash scripts/morning-facts.sh` and take `needsYou.pullRequests` (with what each waits for) and `unfinished` (with its `state`). A null `title` is someone else's PR: don't look it up. For a ticket PR (`T-###` in the title), add the ticket's `Priority:`.

6. **Full backlog snapshot** — every ticket currently in `Docs/tickets/queue/`, `Docs/tickets/backlog/`, and `Docs/tickets/in-progress/` (including the ones already surfaced above — this section is the complete picture, not just the leftovers), sorted by priority tier, then ticket id. For each: ticket id, one-line summary (first sentence of Scope, or the title if Scope is long-form prose), `Priority:` tier, and its `Blocked on:`/`Gated on:` state (name what it's waiting on, or "none").

7. Render using the exact template below — this is the canonical output shape, not just a section list, so the report reads the same regardless of which session or model runs it. Fill in real data; omit no section even if empty (say so explicitly instead, e.g. "No open PRs.").

## Output template

````markdown
# QuestLog Lineup — <today's date, YYYY-MM-DD>

*Generated by `/lineup` · read-only*

---

## ⚾ At Bat / On Deck / In the Hole

**At Bat — T-###** · `P#`
<title/one-line summary>
<eligibility note: "Eligible now — no Blocked on:/Gated on:." plus whether it's never been touched, or resuming an interrupted branch>

**On Deck — T-###** · `P#`
<same shape>

**In the Hole — T-###** · `P#`
<same shape>

<If fewer than 3 eligible tickets exist, say so explicitly here instead of a blank slot, e.g. "Only 2 eligible tickets remain in the queue.">

---

## 📈 Milestone Progress & Deployed Version

**Completed milestones**
- **<version>** — <one-line description>
<repeat oldest-first for every milestone doc AGENTS.md's task-source line marks shipped>

**Deployed: v<X.Y.Z>** · promoted to `main` <YYYY-MM-DD>
<if no dated CHANGELOG.md section matches: "Deployed: v<X.Y.Z> · promotion date not found in CHANGELOG.md">

**Next milestone in queue — <version> (<milestone name>)**
<N> tasks unchecked in the doc · <M> actually remaining (<K> shipped with stale checkboxes, <P> parked/superseded)
- <task id> — <task title> (<T-###>) — <queue/backlog/in-progress · Priority tier, or Blocked on:/Gated on: state>
- <task id> — <task title> (<T-###>) — ✅ shipped, checkbox not yet updated
- <task id> — <task title> (<T-###>) — parked/superseded, see `archive/`
- <task id> — <task title> — unticketed
<repeat for every remaining [ ] top-level task in that milestone doc>
<if none remain: "No remaining tasks in any in-progress milestone doc.">

---

## 🔍 Open PRs Awaiting Review

| Ticket | PR | Priority | Summary | Waiting for |
|---|---|---|---|---|
| T-### | [#<n>](<url>) | P# | <one-line summary> | <`waiting` or `state`> |

*<N> open PRs.*

(If none: "No open PRs against `develop` right now.")

---

## 📋 Backlog Snapshot

### `queue/`

| Ticket | Priority | Summary | Blocked on / Gated on |
|---|---|---|---|
| T-### | P# | <one-line summary> | <ids, or "none"> |

### `backlog/`

| Ticket | Priority | Summary | Blocked on / Gated on |
|---|---|---|---|
| T-### | P# | <one-line summary> | <ids, or "none — interactive only, not nightly-eligible" for the ⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION tickets> |

---

*<N> tickets in the pipeline · <N> PRs awaiting review · queue is <"not empty, nightly spend is active" | "empty, nightly spend is off">*
````

A worked example with mock data lives at `Docs/tickets/LINEUP_SAMPLE.md`.

## What this command does not do

- Does not promote, reorder, or edit any ticket — see `/promote` for that.
- Does not start execution — see `/promote-execute` or `/executor`.
- Does not merge or comment on any PR.

## Setting this up as a daily routine

To have this delivered automatically each morning, add a scheduled task (via the `schedule` skill or `mcp__scheduled-tasks__create_scheduled_task`) with a routine description along these lines:

> Run `/lineup` in the QuestLog repo (`/Users/alexandermeyer/Documents/Code/QuestLog`) and send me the resulting report. Daily on weekday mornings.

Adjust the time/days to taste. This command is read-only, so it's safe to run even on a day nothing changed — the worst case is a report saying the lineup looks the same as yesterday.
