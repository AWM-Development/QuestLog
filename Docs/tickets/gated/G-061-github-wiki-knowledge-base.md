# G-061 — GitHub wiki as the agents' knowledge base

Gate type: 🧠 strategy

Milestone ref: cross-cutting docs decision (ad hoc, follows up on `G-040`)

Opened: 2026-12-25 — by Alex, in an interactive session

Context files (load ONLY these):
  - Docs/implementation-notes/README.md
  - Docs/implementation-notes.d/README.md
  - Docs/tickets/gated/resolved/G-040-implementation-notes-doc-restructure.md
  - Docs/tickets/backlog/T-181-implementation-notes-citation-repoint.md
  - Docs/AUTOPILOT_MANDATE.md §§ 5 and 6

Open question: When a maintained GitHub wiki replaces the implementation notes as what agents trust, is it edited directly on GitHub, or written in the repo and published to the wiki?

Blocks: none yet

Notes: Alex wants the wiki maintained, and to replace the notes as the source of truth. This would supersede `G-040`'s five topic files and `T-212`'s "fragments are never folded" rule. T-181 (backlog, P2) repoints citations to files this would move, so running it first is likely wasted work. The repo's wiki is switched on but has no pages.

## Why now

The notes record what each ticket decided, not how things work today. They are five topic files (about 37,000 words) plus 30 per-ticket files that are never merged in, so an agent has to search both and work out which entry still holds. Every shift adds more. 94 files outside `Docs/` mention the notes, so moving them gets dearer with time.

## Options

**A. The GitHub wiki is the source; agents and Alex edit it directly.**
- For: one copy, editable in the browser, no publishing step.
- Against: a wiki is its own git repository, and GitHub documents no pull requests or branch protection for it. An agent's edit would be live, and trusted by the next agent, with no review. Wiki text can't change in the same PR as the code it describes, and CI can't require it. Each worktree and cloud shift needs a second clone.

**B. Pages live in the repo (`Docs/wiki/`); CI publishes them to the GitHub wiki on merge to `develop`.**
- For: agents read the pages in their own checkout, at the version matching their code. Edits are reviewed with the code, and CI can require them. The wiki is still there to browse.
- Against: edits made on GitHub are overwritten, so Alex edits through the repo. One more workflow to keep working.

**C. No wiki; rewrite the topic files as current-state pages where they are.**
- For: cheapest, with most of the benefit to agents.
- Against: no wiki to browse, which is part of the request.

## Recommendation

B. Agents act on this text unattended, so it needs the same review as code. `G-059` kept ticket plans in the repo for the same reason. The page format matters more than the host: each page says what is true now and why, and is rewritten when that changes, not appended to.

## If Alex says yes

- **Pages:** one per area or concept, starting from the five topics, plus a home page and sidebar. Each keeps the ticket ids behind its decisions, so old `§ T-###` citations can still be found by search.
- **Upkeep:** a ticket that changes how something works updates its page in the same PR; the reviewer checks it. Two tickets that edit the same page don't run in parallel, as with any shared file.
- **Migration:** one area at a time, checking each note against the code and dropping what no longer holds. The old files stay until their area is done, then move to the archive.
- **Rewiring:** `AGENTS.md`, the implementer and reviewer instructions, `ticket-writer`, `/archive-implementation-notes`, the CI notes check and live citations point at the pages. T-181 is absorbed.
- **Publishing:** a one-way workflow. Alex creates the wiki's first page by hand, which GitHub requires. Most of the rewiring and the workflow are on the must-approve list.

Changelog fragments, tickets, reports and `.claude/rules/` stay as they are.

## Hard to undo

Under B, little: the pages are ordinary files and the wiki is a copy. The rewrite is the risk, since condensing can lose a rationale; the archive keeps the original text. Under A, moving back means reconciling edits nobody reviewed. The repo is public, so the wiki is too.

Untested: whether a workflow's built-in token can push to the wiki, or a separate credential is needed; and, for A only, whether a cloud shift can reach the wiki repository.
